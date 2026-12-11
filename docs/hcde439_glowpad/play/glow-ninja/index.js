// Glow Ninja is a glowing, fruit-slicing arcade game that helps players feel every hit in the real world, not just on screen.
// It responds to joystick flicks and a difficulty knob by flashing an RGB LED in the sliced fruit's color and playing its note on a buzzer.

// Canvas width in pixels
const W = 900;
// Canvas height in pixels
const H = 600;
// Serial speed; must match Serial.begin() in the firmware
const BAUD_RATE = 115200;
// Downward pull added to every fruit's speed each frame, in pixels per frame per frame
const GRAVITY = 0.3;
// The blade must move at least this many pixels in one frame to cut, so a blade held still slices nothing
const MIN_CUT_SPEED = 10;
// How many recent blade positions the glowing trail keeps
const TRAIL_LENGTH = 10;
// How far the blade moves toward the joystick's spot each frame (0.5 = half way), which smooths out jitter
const BLADE_EASE = 0.5;
// Lives at the start of a game
const START_LIVES = 3;
// Slow motion lasts this long, in milliseconds
const SLOW_MS = 3000;
// Slow motion can be used again this long after it starts, in milliseconds
const SLOW_COOLDOWN_MS = 10000;
// Game speed during slow motion: 35 percent
const SLOW_SCALE = 0.35;
// How long the LED shows a slice color, in milliseconds
const FLASH_MS = 250;
// Slices this close together in time (ms) count as one combo
const COMBO_MS = 250;
// Shortest time between two LED color lines sent to the Arduino, in milliseconds
const COLOR_GAP_MS = 40;
// Lowest pitch sent to the buzzer, in Hz: small passive buzzers are loudest roughly from 2000 to 4000 Hz
const LOUD_LOW_HZ = 1800;
// Highest pitch sent to the buzzer, in Hz; set both to the loud range found with buzzer_range.ino
const LOUD_HIGH_HZ = 3600;
// The game's notes go from about 80 Hz (lowest) to 2000 Hz (highest) before they are moved
const GAME_LOW_HZ = 80;
// Highest game note before it is moved
const GAME_HIGH_HZ = 2000;
// Fruit types: skin color, inside color, LED color, radius in pixels and buzzer pitch in Hz (notes C5 to C6)
const FRUITS = [
  // Apple: note C5
  { skin: [200, 30, 40], flesh: [255, 236, 190], led: [255, 0, 0], r: 30, hz: 523 },
  // Orange: note D5
  { skin: [255, 140, 20], flesh: [255, 190, 90], led: [255, 70, 0], r: 32, hz: 587 },
  // Lemon: note E5
  { skin: [250, 220, 40], flesh: [255, 245, 150], led: [255, 190, 0], r: 28, hz: 659 },
  // Lime: note G5
  { skin: [90, 190, 40], flesh: [200, 245, 140], led: [40, 255, 0], r: 26, hz: 784 },
  // Watermelon: note A5
  { skin: [30, 120, 50], flesh: [240, 60, 80], led: [255, 0, 40], r: 40, hz: 880 },
  // Plum: note C6
  { skin: [110, 40, 150], flesh: [230, 190, 90], led: [140, 0, 255], r: 26, hz: 1047 },
];

// The serial port object from the p5.webserial library
let port;
// The Connect / Disconnect button
let connectBtn;
// True after the first line arrives from the Arduino, which means it has finished restarting
let ready = false;
// Status message shown on the page
let status = '';
// Latest joystick X reading, 0 to 1023
let joyX = 512;
// Latest joystick Y reading, 0 to 1023
let joyY = 512;
// Latest press count from the Arduino
let presses = 0;
// Press count from the previous line, or null before the first line
let lastPresses = null;
// Latest knob reading, 0 to 1023, or null before the Arduino reports one
let knob = null;
// Set to -1 to turn the joystick's up/down the other way
let ySign = 1;
// Difficulty from 0 (easy) to 1 (hard); the knob sets it, or the arrow keys without the Arduino
let difficulty = 0.4;

// Which screen is showing: 'ready', 'play' or 'over'
let state = 'ready';
// Points this game
let score = 0;
// Highest score since the page loaded
let best = 0;
// Lives left this game
let lives = START_LIVES;
// Whole fruits and bombs in the air
let fruits = [];
// Fruit halves falling after a slice
let halves = [];
// Juice drops and explosion bits
let particles = [];
// Recent blade positions, for the glowing trail
let trail = [];
// Blade position this frame
let bladeX = W / 2;
// Blade height position this frame
let bladeY = H / 2;
// Blade position in the previous frame
let prevX = W / 2;
// Blade height position in the previous frame
let prevY = H / 2;
// True when the blade can cut: always with the joystick, only while the mouse button is held without it
let cutting = false;
// Game clock in milliseconds; it runs slower during slow motion
let clock = 0;
// Game clock time when the next fruit is thrown
let nextLaunch = 0;
// Real time when slow motion ends
let slowUntil = 0;
// Real time when slow motion can be used again
let slowReadyAt = 0;
// Real time of the last slice, for combos
let lastSliceMs = -1000;
// Slices in the current combo
let combo = 0;
// Combo message shown on the screen
let comboText = '';
// Real time when the combo message disappears
let comboUntil = 0;
// Color the LED flashes after a slice or a bomb
let flashColor = [0, 0, 0];
// Real time when the LED flash ends
let flashUntil = 0;
// Real time when the red screen flash from a bomb ends
let hitUntil = 0;
// Next note to send to the buzzer, or null
let pendingTone = null;
// Last note sent, shown on the page
let lastNote = 0;
// Real time when the note label disappears
let noteUntil = 0;
// True when sounds are switched off with the M key
let muted = false;
// The last LED color line sent, so the same line is not sent again and again
let lastColorLine = '';
// Real time the last LED color line was sent
let lastColorMs = 0;

// setup() runs once when the page loads
function setup() {
  // Make the 900 x 600 canvas
  const canvas = createCanvas(W, H);
  // Put it inside the element with id "stage"
  canvas.parent('stage');
  // Make the serial port object (p5.webserial library)
  port = createSerial();
  // Ports this browser was allowed to use before
  const usedPorts = usedSerialPorts();
  // If there is one, reopen it without asking again
  if (usedPorts.length > 0) port.open(usedPorts[0], BAUD_RATE);
  // Make the connect button
  connectBtn = createButton('Connect Arduino');
  // Put it in the element with id "controls"
  connectBtn.parent('controls');
  // Open or close the port when it is clicked
  connectBtn.mousePressed(toggleConnection);
}

// draw() runs about 60 times per second
function draw() {
  // Read the lines the Arduino has sent
  readSerial();
  // Real time in milliseconds
  const now = millis();
  // Game speed: slower during slow motion
  const speed = now < slowUntil ? SLOW_SCALE : 1;
  // How many 60-per-second frames this frame stands for, so the game runs at the same speed on slow computers
  const f = Math.min(deltaTime / 16.67, 3) * speed;
  // Move the game clock forward
  clock += deltaTime * speed;
  // Move the blade from the joystick or the mouse
  moveBlade();
  // Run the game only while playing
  if (state === 'play') {
    // Throw new fruit when it is time
    launchFruit();
    // Move the fruit and count the ones that fall
    updateFruits(f, now);
    // Cut any fruit the blade passes through
    checkCuts(now);
  }
  // Move the halves and juice
  updatePieces(f);
  // Draw the background
  drawBackground(now);
  // Draw the halves and juice
  drawPieces();
  // Draw the whole fruit and bombs
  fruits.forEach(drawFruit);
  // Draw the blade trail
  drawTrail();
  // Draw the score, lives and meters
  drawHud(now);
  // Draw the start or game-over screen on top when not playing
  if (state !== 'play') drawOverlay();
  // Send the LED color and any new note to the Arduino
  sendToArduino(now);
}

// Moves the blade: the joystick sets its spot directly, so a quick flick of the stick is a quick swipe
function moveBlade() {
  // Remember where the blade was
  prevX = bladeX;
  // Remember the previous height position too
  prevY = bladeY;
  // With the Arduino connected, the joystick steers the blade
  if (ready) {
    // Stick left (0) to right (1023) maps to the left edge to the right edge of the canvas
    const tx = map(joyX, 0, 1023, 20, W - 20);
    // Stick up/down maps to top/bottom, turned around if F was pressed
    const ty = map(ySign === 1 ? joyY : 1023 - joyY, 0, 1023, 20, H - 20);
    // Move part of the way to that spot
    bladeX = lerp(bladeX, tx, BLADE_EASE);
    // Same for the height position
    bladeY = lerp(bladeY, ty, BLADE_EASE);
    // The joystick blade can always cut
    cutting = true;
  }
  // Without the Arduino, the mouse is the blade
  if (!ready) {
    // Blade follows the mouse, kept on the canvas
    bladeX = constrain(mouseX, 0, W);
    // Same for the height position
    bladeY = constrain(mouseY, 0, H);
    // It only cuts while the mouse button is held, like a finger on a touch screen
    cutting = mouseIsPressed;
  }
  // Add this position to the trail while cutting, or clear the trail otherwise
  if (cutting) trail.push({ x: bladeX, y: bladeY });
  // Clear the trail when not cutting
  else trail = [];
  // Keep only the newest positions
  if (trail.length > TRAIL_LENGTH) trail.shift();
}

// Throws one to four fruit when the game clock reaches the next launch time
function launchFruit() {
  // Not time yet
  if (clock < nextLaunch) return;
  // More fruit per throw when harder: 1 to 2 easy, up to 4 hard
  const count = 1 + Math.floor(random(0, 1 + difficulty * 3));
  // Throw each one
  for (let i = 0; i < count; i++) {
    // Chance that this one is a bomb: 8 percent easy, 22 percent hard
    const bomb = random() < lerp(0.08, 0.22, difficulty);
    // Pick a fruit type at random
    const type = random(FRUITS);
    // Start somewhere along the bottom, away from the edges
    const x = random(120, W - 120);
    // Add it, starting just below the canvas and moving up and toward the middle
    fruits.push({ x, y: H + 40, vx: (W / 2 - x) * random(0.004, 0.009), vy: -random(13, 16.5), r: bomb ? 26 : type.r, type, bomb, angle: 0, spin: random(-0.08, 0.08) });
  }
  // Next throw: every 1.6 s when easy down to every 0.6 s when hard
  nextLaunch = clock + lerp(1600, 600, difficulty);
}

// Moves every fruit; a fruit that falls off the bottom costs a life (a bomb does not)
function updateFruits(f, now) {
  // Go backward so removing a fruit does not skip the next one
  for (let i = fruits.length - 1; i >= 0; i--) {
    // This fruit
    const fr = fruits[i];
    // Gravity pulls it down
    fr.vy += GRAVITY * f;
    // Move sideways
    fr.x += fr.vx * f;
    // Move up or down
    fr.y += fr.vy * f;
    // Spin it
    fr.angle += fr.spin * f;
    // It fell off the bottom on its way down
    if (fr.y > H + 60 && fr.vy > 0) {
      // Remove it
      fruits.splice(i, 1);
      // A missed fruit costs a life
      if (!fr.bomb) loseLife('miss', now);
      // Stop if the game just ended
      if (state !== 'play') return;
    }
  }
}

// True if the line from (x1, y1) to (x2, y2) passes within r pixels of (cx, cy)
function segmentHitsCircle(x1, y1, x2, y2, cx, cy, r) {
  // Line direction, sideways part
  const dx = x2 - x1;
  // Line direction, up/down part
  const dy = y2 - y1;
  // Line length squared
  const len2 = dx * dx + dy * dy;
  // How far along the line the point nearest the center is, from 0 (start) to 1 (end)
  const t = len2 === 0 ? 0 : constrain(((cx - x1) * dx + (cy - y1) * dy) / len2, 0, 1);
  // Is that nearest point inside the circle?
  return dist(x1 + t * dx, y1 + t * dy, cx, cy) <= r;
}

// Slices every fruit or bomb the blade crossed this frame, if it moved fast enough
function checkCuts(now) {
  // A blade that is not cutting, or moving too slowly, slices nothing
  if (!cutting || dist(prevX, prevY, bladeX, bladeY) < MIN_CUT_SPEED) return;
  // Go backward so removing a fruit does not skip the next one
  for (let i = fruits.length - 1; i >= 0; i--) {
    // This fruit
    const fr = fruits[i];
    // Skip it if the blade's path this frame missed it
    if (!segmentHitsCircle(prevX, prevY, bladeX, bladeY, fr.x, fr.y, fr.r)) continue;
    // Remove it from the air
    fruits.splice(i, 1);
    // A bomb costs a life
    if (fr.bomb) hitBomb(fr, now);
    // A fruit scores
    else sliceFruit(fr, now);
    // Stop if the game just ended
    if (state !== 'play') return;
  }
}

// Splits a fruit in two, scores it, flashes the LED in its color and plays its note
function sliceFruit(fr, now) {
  // Slices within 250 ms of each other build a combo
  combo = now - lastSliceMs < COMBO_MS ? combo + 1 : 1;
  // Remember when this slice happened
  lastSliceMs = now;
  // One point per fruit
  score += 1;
  // Three or more in one combo earn a bonus point
  if (combo >= 3) {
    // Bonus point
    score += 1;
    // Show the combo on the screen
    comboText = combo + ' fruit combo! +1';
    // For 0.8 s
    comboUntil = now + 800;
  }
  // Direction the blade was moving
  const a = Math.atan2(bladeY - prevY, bladeX - prevX);
  // The two halves fly apart at right angles to the cut
  for (const side of [1, -1]) {
    // Add one half, pushed out to its side
    halves.push({ x: fr.x, y: fr.y, vx: fr.vx - Math.sin(a) * 2.5 * side, vy: fr.vy + Math.cos(a) * 2.5 * side, angle: a + (side === 1 ? 0 : PI), spin: 0.06 * side, r: fr.r, type: fr.type });
  }
  // Fourteen juice drops in the fruit's LED color
  for (let i = 0; i < 14; i++) particles.push({ x: fr.x, y: fr.y, vx: random(-5, 5), vy: random(-6, 2), life: 1, c: fr.type.led });
  // Flash the LED in the fruit's color
  flash(fr.type.led, now, FLASH_MS);
  // Play the fruit's note, 12 percent higher for each extra fruit in the combo
  beep(Math.min(2000, Math.round(fr.type.hz * (1 + 0.12 * (combo - 1)))), 80);
}

// A sliced bomb: explosion, red screen and LED, low buzz, and one life lost
function hitBomb(fr, now) {
  // Thirty orange and gray bits
  for (let i = 0; i < 30; i++) particles.push({ x: fr.x, y: fr.y, vx: random(-8, 8), vy: random(-8, 4), life: 1, c: i % 2 ? [255, 140, 0] : [120, 120, 120] });
  // Flash the screen red for 0.3 s
  hitUntil = now + 300;
  // Lose the life with the bomb sound and light
  loseLife('bomb', now);
}

// Takes away a life with a sound and LED flash, and ends the game at zero
function loseLife(kind, now) {
  // One life fewer
  lives -= 1;
  // A bomb: bright red LED for 0.6 s and a low 110 Hz buzz for 0.4 s
  if (kind === 'bomb') {
    // Red flash
    flash([255, 0, 0], now, 600);
    // Low buzz
    beep(110, 400);
  }
  // A missed fruit: dim red LED and a short 180 Hz blip
  if (kind === 'miss') {
    // Dim red flash
    flash([90, 0, 0], now, 300);
    // Short blip
    beep(180, 150);
  }
  // Out of lives: game over
  if (lives <= 0) gameOver();
}

// Ends the game
function gameOver() {
  // Show the game-over screen
  state = 'over';
  // Keep the best score
  best = Math.max(best, score);
  // Remove the fruit still in the air
  fruits = [];
  // A long low 98 Hz note
  beep(98, 700);
}

// Starts a new game
function startGame() {
  // Show the game
  state = 'play';
  // Score back to 0
  score = 0;
  // Full lives
  lives = START_LIVES;
  // Clear the fruit
  fruits = [];
  // Clear the halves
  halves = [];
  // Clear the juice
  particles = [];
  // First throw 0.8 s from now
  nextLaunch = clock + 800;
  // Slow motion is ready
  slowReadyAt = 0;
  // And not running
  slowUntil = 0;
  // A short high note to say go
  beep(784, 120);
}

// Turns on slow motion if it has recharged
function trySlowMotion(now) {
  // Not recharged yet
  if (now < slowReadyAt) return;
  // Run for 3 s
  slowUntil = now + SLOW_MS;
  // Usable again in 10 s
  slowReadyAt = now + SLOW_COOLDOWN_MS;
  // A short high blip
  beep(1047, 60);
}

// The joystick button (or space): start a game, or slow motion while playing
function stickPressed() {
  // On the start or game-over screen, start a game
  if (state !== 'play') startGame();
  // While playing, slow motion
  else trySlowMotion(millis());
}

// Moves the halves and juice and removes the finished ones
function updatePieces(f) {
  // Each half
  for (const h of halves) {
    // Gravity
    h.vy += GRAVITY * f;
    // Move sideways
    h.x += h.vx * f;
    // Move up or down
    h.y += h.vy * f;
    // Spin
    h.angle += h.spin * f;
  }
  // Keep only halves still on the screen
  halves = halves.filter((h) => h.y < H + 80);
  // Each drop
  for (const p of particles) {
    // Half gravity, so drops float a little
    p.vy += GRAVITY * 0.5 * f;
    // Move sideways
    p.x += p.vx * f;
    // Move up or down
    p.y += p.vy * f;
    // Fade
    p.life -= 0.03 * f;
  }
  // Keep only drops that have not faded
  particles = particles.filter((p) => p.life > 0);
}

// Sets the LED flash color and how long it lasts
function flash(color, now, ms) {
  // The color
  flashColor = color;
  // When it ends
  flashUntil = now + ms;
}

// Queues a note for the buzzer and shows it on the page
function beep(hz, ms) {
  // Show the note on the page for 0.4 s
  lastNote = hz;
  // When the label disappears
  noteUntil = millis() + 400;
  // Queue it unless sound is off, moved into the buzzer's loud range
  if (!muted) pendingTone = { hz: loudHz(hz), ms };
}

// Moves a game note into the buzzer's loud range and keeps the order: low notes stay lowest, high notes stay highest
function loudHz(hz) {
  // Where the note sits between the game's lowest and highest notes, 0 to 1, measured in octaves
  const t = constrain(Math.log(hz / GAME_LOW_HZ) / Math.log(GAME_HIGH_HZ / GAME_LOW_HZ), 0, 1);
  // The same place between the loud range's ends, also in octaves, rounded to whole Hz
  return Math.round(LOUD_LOW_HZ * Math.pow(LOUD_HIGH_HZ / LOUD_LOW_HZ, t));
}

// The LED color right now: a flash after a hit, otherwise a color that shows the game state
function ledColor(now) {
  // A flash wins
  if (now < flashUntil) return flashColor;
  // A slow wave from 0 to 1 and back, every 2.5 s
  const wave = 0.5 + 0.5 * Math.sin(now / 400);
  // Start screen: blue breathing light
  if (state === 'ready') return [0, Math.round(40 * wave), Math.round(140 * wave)];
  // Game over: red breathing light
  if (state === 'over') return [Math.round(140 * wave), 0, 0];
  // Slow motion: purple
  if (now < slowUntil) return [90, 0, 160];
  // Lives as a color: green with 3, yellow with 2, orange with 1
  return lives >= 3 ? [0, 120, 0] : lives === 2 ? [120, 90, 0] : [160, 30, 0];
}

// Sends any new note and the LED color to the Arduino as text lines
function sendToArduino(now) {
  // Only once the Arduino is running
  if (!ready) return;
  // Text to send this frame
  let out = '';
  // A queued note: "T hz,ms"
  if (pendingTone) {
    // Add the note line
    out += `T ${pendingTone.hz},${pendingTone.ms}\n`;
    // It has been sent
    pendingTone = null;
  }
  // The LED color line: "C r,g,b"
  const line = `C ${ledColor(now).join(',')}\n`;
  // Send it if it changed and 40 ms have passed since the last one
  if (line !== lastColorLine && now - lastColorMs >= COLOR_GAP_MS) {
    // Add the color line
    out += line;
    // Remember it
    lastColorLine = line;
    // And when it was sent
    lastColorMs = now;
  }
  // Send everything in one write
  if (out) port.write(out);
}

// Opens the port if it is closed, or closes it if it is open
function toggleConnection() {
  // Closed: ask the user to pick the Arduino and open it at 115200 baud
  if (!port.opened()) port.open(BAUD_RATE);
  // Open: close it
  else port.close();
}

// Reads the lines that have arrived and keeps the button and status up to date
function readSerial() {
  // Not connected: reset and stop
  if (!port.opened()) {
    // The Arduino restarts when the port opens, so wait for its first line before sending again
    ready = false;
    // Forget the old press count, since the Arduino starts again at 0
    lastPresses = null;
    // Send the LED color again once ready
    lastColorLine = '';
    // Button text
    connectBtn.html('Connect Arduino');
    // Status text
    status = 'serial' in navigator ? 'Not connected: hold the mouse button and swipe to slice.' : 'This browser has no Web Serial. Use Chrome or Edge.';
    // Nothing to read
    return;
  }
  // Connected: the button closes the port
  connectBtn.html('Disconnect');
  // Show this until the first line arrives
  if (!ready) status = 'Connected, waiting for the Arduino...';
  // Take one complete line; it is empty if no full line has arrived yet
  let line = port.readUntil('\n');
  // Handle lines until none are left
  while (line.length > 0) {
    // Use the line
    handleLine(line);
    // Take the next one
    line = port.readUntil('\n');
  }
}

// Handles one line from the Arduino: "x,y,presses,knob"
function handleLine(line) {
  // Split at the commas and turn each piece into a number
  const parts = line.trim().split(',').map(Number);
  // Ignore broken lines, such as a half line right after the Arduino restarts
  if (parts.length !== 4 || parts.some(isNaN)) return;
  // Joystick X
  joyX = parts[0];
  // Joystick Y
  joyY = parts[1];
  // Press count
  presses = parts[2];
  // Knob reading
  knob = parts[3];
  // Knob 0 to 1023 becomes difficulty 0 to 1
  difficulty = knob / 1023;
  // A change in the count means the stick was pressed
  if (lastPresses !== null && presses !== lastPresses) stickPressed();
  // Remember the count for next time
  lastPresses = presses;
  // The Arduino is running, so commands can be sent
  ready = true;
  // Tell the user
  status = 'Live: joystick + knob -> page, LED + buzzer <- page.';
}

// Runs when a key is pressed
function keyPressed() {
  // Space does what the joystick button does
  if (key === ' ') stickPressed();
  // S turns on slow motion
  if ((key === 's' || key === 'S') && state === 'play') trySlowMotion(millis());
  // M switches the buzzer sounds off and on
  if (key === 'm' || key === 'M') muted = !muted;
  // F turns the joystick's up/down the other way
  if (key === 'f' || key === 'F') ySign = -ySign;
  // Without the knob, the up arrow makes the game harder
  if (!ready && keyCode === UP_ARROW) difficulty = Math.min(1, difficulty + 0.1);
  // And the down arrow makes it easier
  if (!ready && keyCode === DOWN_ARROW) difficulty = Math.max(0, difficulty - 0.1);
  // Stop space and the arrow keys from scrolling the page
  return !(key === ' ' || keyCode === UP_ARROW || keyCode === DOWN_ARROW);
}

// Runs when the mouse is clicked
function mousePressed() {
  // A click on the canvas starts a game from the start or game-over screen
  if (state !== 'play' && mouseX >= 0 && mouseX <= W && mouseY >= 0 && mouseY <= H) startGame();
}

// Draws the dark wooden board, plus the red bomb flash and the slow-motion tint
function drawBackground(now) {
  // Dark brown
  background(28, 20, 15);
  // Plank lines
  stroke(42, 30, 22);
  // Thick lines
  strokeWeight(3);
  // One every 75 pixels down the board
  for (let y = 75; y < H; y += 75) line(0, y, W, y);
  // No outline for the tints
  noStroke();
  // Red flash after a bomb, fading out
  if (now < hitUntil) {
    // Red, more see-through as it ends
    fill(255, 40, 30, ((hitUntil - now) / 300) * 120);
    // Cover the board
    rect(0, 0, W, H);
  }
  // Purple tint during slow motion
  if (now < slowUntil) {
    // Faint purple
    fill(110, 40, 200, 45);
    // Cover the board
    rect(0, 0, W, H);
  }
}

// Draws one whole fruit or bomb
function drawFruit(fr) {
  // Save the drawing settings
  push();
  // Move to the fruit
  translate(fr.x, fr.y);
  // Turn it
  rotate(fr.angle);
  // No outline
  noStroke();
  // A bomb
  if (fr.bomb) {
    // Fuse color
    stroke(170, 140, 90);
    // Fuse thickness
    strokeWeight(3);
    // Fuse
    line(0, -fr.r, 8, -fr.r - 12);
    // No outline for the body
    noStroke();
    // Almost black body
    fill(35);
    // Body
    circle(0, 0, fr.r * 2);
    // Flickering spark, yellow to orange
    fill(255, random(140, 230), 0);
    // Spark at the end of the fuse
    circle(8, -fr.r - 12, random(6, 11));
    // Red warning cross on the body
    fill(220, 40, 40);
    // Cross text size
    textSize(fr.r);
    // Center the cross
    textAlign(CENTER, CENTER);
    // Draw it
    text('✕', 0, 2);
  }
  // A fruit
  if (!fr.bomb) {
    // Skin color
    fill(fr.type.skin);
    // Body
    circle(0, 0, fr.r * 2);
    // Soft white shine
    fill(255, 255, 255, 60);
    // Shine in the upper left
    circle(-fr.r * 0.35, -fr.r * 0.35, fr.r * 0.6);
    // Leaf color
    fill(70, 170, 60);
    // Leaf on top
    ellipse(fr.r * 0.25, -fr.r - 2, 14, 7);
  }
  // Restore the drawing settings
  pop();
}

// Draws the halves and the juice
function drawPieces() {
  // No outlines
  noStroke();
  // Each half
  for (const h of halves) {
    // Save the drawing settings
    push();
    // Move to the half
    translate(h.x, h.y);
    // Turn it so its flat side faces the cut
    rotate(h.angle);
    // Skin color
    fill(h.type.skin);
    // Half circle of skin
    arc(0, 0, h.r * 2, h.r * 2, 0, PI, CHORD);
    // Inside color
    fill(h.type.flesh);
    // Slightly smaller half circle of flesh
    arc(0, 0, h.r * 1.7, h.r * 1.7, 0, PI, CHORD);
    // Restore the drawing settings
    pop();
  }
  // Each drop
  for (const p of particles) {
    // Its color, fading out
    fill(p.c[0], p.c[1], p.c[2], 255 * p.life);
    // Smaller as it fades
    circle(p.x, p.y, 3 + 6 * p.life);
  }
}

// Draws the glowing blade trail, thin and faint at the tail and thick and bright at the tip
function drawTrail() {
  // White glow around the trail
  drawingContext.shadowColor = 'rgba(180, 220, 255, 0.9)';
  // Glow size
  drawingContext.shadowBlur = 14;
  // Each piece of the trail, oldest first
  for (let i = 1; i < trail.length; i++) {
    // How new this piece is, 0 to 1
    const k = i / (trail.length - 1);
    // Brighter when newer
    stroke(230, 245, 255, 255 * k);
    // Thicker when newer
    strokeWeight(2 + 9 * k);
    // Round ends
    strokeCap(ROUND);
    // Draw the piece
    line(trail[i - 1].x, trail[i - 1].y, trail[i].x, trail[i].y);
  }
  // Turn the glow off
  drawingContext.shadowBlur = 0;
  // With the joystick, show where the blade tip is even when it is still
  if (ready) {
    // No fill
    noFill();
    // Light blue ring
    stroke(180, 220, 255);
    // Thin
    strokeWeight(2);
    // Ring at the tip
    circle(bladeX, bladeY, 18);
  }
}

// Draws the score, lives, difficulty, slow motion, LED and buzzer readouts
function drawHud(now) {
  // No outline for text
  noStroke();
  // White
  fill(255);
  // Score at the top left
  textAlign(LEFT, TOP);
  // Big
  textSize(34);
  // Score
  text(score, 20, 14);
  // Small
  textSize(13);
  // Best score under it
  text('best ' + best, 22, 54);
  // Status in the middle at the top
  textAlign(CENTER, TOP);
  // Gray
  fill(190);
  // Status line
  text(status, W / 2, 12);
  // Lives as three X marks at the top right: red for each life lost
  for (let i = 0; i < START_LIVES; i++) {
    // Mark position, from the right
    const x = W - 40 - i * 36;
    // Red if this life is lost, gray if not
    stroke(i < START_LIVES - lives ? color(240, 60, 50) : color(90));
    // Thick
    strokeWeight(5);
    // One stroke of the X
    line(x - 10, 20, x + 10, 40);
    // The other stroke
    line(x + 10, 20, x - 10, 40);
  }
  // No outline
  noStroke();
  // Readout text color
  fill(220);
  // Left-aligned
  textAlign(LEFT, BASELINE);
  // Small
  textSize(12);
  // Difficulty label, from the knob or the arrow keys
  text(knob === null ? 'difficulty (up/down keys)' : `difficulty (knob ${knob} = ${(knob * 5 / 1023).toFixed(2)} V)`, 20, H - 46);
  // Bar background
  fill(60, 48, 40);
  // Empty bar
  rect(20, H - 38, 180, 10, 5);
  // Orange
  fill(255, 160, 40);
  // Filled part
  rect(20, H - 38, 180 * difficulty, 10, 5);
  // Slow-motion label
  fill(220);
  // Shows seconds left, seconds to recharge, or ready
  text(now < slowUntil ? 'slow-mo ' + ((slowUntil - now) / 1000).toFixed(1) + ' s' : now < slowReadyAt ? 'slow-mo recharging ' + Math.ceil((slowReadyAt - now) / 1000) + ' s' : 'slow-mo ready (press stick / S)', 230, H - 46);
  // The LED color being sent
  const c = ledColor(now);
  // Glow in that color
  drawingContext.shadowColor = `rgb(${c[0]},${c[1]},${c[2]})`;
  // Glow size
  drawingContext.shadowBlur = 20;
  // LED color
  fill(c[0], c[1], c[2]);
  // LED preview
  circle(W - 210, H - 38, 22);
  // Glow off
  drawingContext.shadowBlur = 0;
  // Text color
  fill(220);
  // LED values
  text(`LED ${c.join(', ')}`, W - 192, H - 34);
  // The last note, shown briefly
  if (now < noteUntil) text(muted ? 'buzzer muted' : `♪ buzzer ${lastNote} Hz`, W - 192, H - 16);
  // Combo message in the middle
  if (now < comboUntil) {
    // Yellow
    fill(255, 220, 60);
    // Centered
    textAlign(CENTER, CENTER);
    // Big
    textSize(30);
    // The message
    text(comboText, W / 2, 110);
  }
}

// Draws the start or game-over screen
function drawOverlay() {
  // Dark see-through layer
  fill(0, 0, 0, 150);
  // No outline
  noStroke();
  // Cover the board
  rect(0, 0, W, H);
  // Centered text
  textAlign(CENTER, CENTER);
  // Light text
  fill(255);
  // Big
  textSize(56);
  // Title or game over
  text(state === 'ready' ? 'Glow Ninja' : 'Game over', W / 2, H / 2 - 90);
  // Medium
  textSize(18);
  // Instructions or score
  text(state === 'ready' ? 'Flick the joystick across fruit to slice them. Avoid the bombs.' : `Score ${score}    Best ${best}`, W / 2, H / 2 - 20);
  // Start hint
  text('Press the joystick, Space, or click to ' + (state === 'ready' ? 'start' : 'play again'), W / 2, H / 2 + 16);
  // Gray
  fill(180);
  // Small
  textSize(14);
  // Help line
  text('Knob = difficulty   Press stick in game = slow motion   M = mute   F = flip up/down   No Arduino: hold mouse and swipe', W / 2, H / 2 + 70);
}
