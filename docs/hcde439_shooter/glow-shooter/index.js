// Glow Shooter: fly a ship with the Arduino joystick and blast rocks. The knob splits power between shield and weapons.
// The real RGB LED shows the power split and flashes on hits; the real buzzer plays lasers and explosions.

// Canvas width in pixels
const W = 900;
// Canvas height in pixels
const H = 600;
// Serial speed; must match Serial.begin() in the firmware
const BAUD_RATE = 115200;
// Joystick reading when the stick is let go: the middle of 0 to 1023
const JOY_CENTER = 512;
// Stick pushes smaller than 12 percent count as zero, because a real stick rests a little off center
const DEAD_ZONE = 0.12;
// Speed added per frame at a full push, in pixels per frame per frame
const THRUST = 0.35;
// Speed kept each frame (the rest is lost), so the ship coasts to a stop
const DRAG = 0.96;
// Top speed in pixels per frame (7 x 60 = 420 pixels per second)
const MAX_SPEED = 7;
// Radius of the ship for hits, in pixels
const SHIP_R = 14;
// Time between automatic shots, in milliseconds
const FIRE_MS = 220;
// Shot speed in pixels per frame
const SHOT_SPEED = 10;
// Hull points at the start of a game
const START_HULL = 100;
// Hull damage from one rock hit with no shield at all
const HIT_DAMAGE = 30;
// How much a full shield takes off that damage (0.8 = 80 percent less)
const SHIELD_BLOCK = 0.8;
// After a hit the ship cannot be hit again for this long, in milliseconds
const SAFE_MS = 1000;
// The shockwave (joystick press) clears rocks within this many pixels
const WAVE_RADIUS = 230;
// The shockwave can be used again this long after it is used, in milliseconds
const WAVE_COOLDOWN_MS = 8000;
// Most rocks allowed on screen at once
const MAX_ROCKS = 14;
// Rock sizes 0 (small), 1 (medium), 2 (big): radius, hit points, score and explosion note in Hz
const SIZES = [
  // Small
  { r: 14, hp: 1, points: 3, hz: 440 },
  // Medium
  { r: 24, hp: 2, points: 2, hz: 330 },
  // Big
  { r: 40, hp: 4, points: 1, hz: 220 },
];
// Shortest time between two LED color lines sent to the Arduino, in milliseconds
const COLOR_GAP_MS = 40;

// The serial port object from the p5.webserial library
let port;
// The Connect / Disconnect button
let connectBtn;
// True after the first line arrives from the Arduino, which means it has finished restarting
let ready = false;
// Status message shown on the page
let status = '';
// Latest joystick X reading, 0 to 1023
let joyX = JOY_CENTER;
// Latest joystick Y reading, 0 to 1023
let joyY = JOY_CENTER;
// Latest press count from the Arduino
let presses = 0;
// Press count from the previous line, or null before the first line
let lastPresses = null;
// Latest knob reading, 0 to 1023, or null before the Arduino reports one
let knob = null;
// Set to -1 to turn the joystick's up/down the other way
let ySign = 1;
// Weapon power from 0 to 1; shield power is 1 minus this. The knob sets it, or Q and E without the Arduino
let weapon = 0.5;

// Which screen is showing: 'ready', 'play' or 'over'
let state = 'ready';
// Points this game
let score = 0;
// Highest score since the page loaded
let best = 0;
// The ship: position, speed, facing angle and hull points
let ship = { x: W / 2, y: H / 2, vx: 0, vy: 0, angle: -Math.PI / 2, hull: START_HULL };
// Shots in flight
let shots = [];
// Rocks in flight
let rocks = [];
// Explosion sparks
let sparks = [];
// Background stars: position and brightness
let stars = [];
// Game clock in milliseconds
let clock = 0;
// Game clock time of the next shot
let nextShot = 0;
// Game clock time of the next new rock
let nextRock = 0;
// Real time when the ship can be hit again
let safeUntil = 0;
// Real time when the shockwave can be used again
let waveReadyAt = 0;
// Shockwave ring: center, current radius, or null when none is running
let wave = null;
// Color the LED flashes after a hit or explosion
let flashColor = [0, 0, 0];
// Real time when the LED flash ends
let flashUntil = 0;
// Real time when the red screen flash from a hit ends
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
  // Make 120 stars at random spots
  for (let i = 0; i < 120; i++) stars.push({ x: random(W), y: random(H), b: random(60, 220) });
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
  // How many 60-per-second frames this frame stands for, so the game runs at the same speed on slow computers
  const f = Math.min(deltaTime / 16.67, 3);
  // Move the game clock forward
  clock += deltaTime;
  // Run the game only while playing
  if (state === 'play') {
    // Fly the ship from the joystick or the keys
    flyShip(f);
    // Fire automatically
    autoFire();
    // Add rocks over time
    spawnRocks();
    // Move the shots and rocks and check what hits what
    updateShots(f, now);
    // Move the rocks and check if they hit the ship
    updateRocks(f, now);
    // Grow the shockwave ring
    updateWave(f, now);
  }
  // Move and fade the sparks
  updateSparks(f);
  // Draw the stars and tints
  drawBackground(now);
  // Draw the rocks
  rocks.forEach(drawRock);
  // Draw the shots
  drawShots();
  // Draw the sparks
  drawSparks();
  // Draw the shockwave ring
  drawWave();
  // Draw the ship and its shield while playing
  if (state === 'play') drawShip(now);
  // Draw the score, hull, power split and readouts
  drawHud(now);
  // Draw the start or game-over screen on top when not playing
  if (state !== 'play') drawOverlay();
  // Send the LED color and any new note to the Arduino
  sendToArduino(now);
}

// Turns one joystick reading (0 to 1023) into a push from -1 to 1, with zero inside the dead zone
function axis(raw) {
  // How far from the center, as a fraction of the half range
  const v = constrain((raw - JOY_CENTER) / JOY_CENTER, -1, 1);
  // Small pushes count as zero
  return Math.abs(v) < DEAD_ZONE ? 0 : v;
}

// Speeds the ship up in the direction the stick is pushed, then moves it; it wraps around the edges
function flyShip(f) {
  // Sideways push from the joystick
  let px = axis(joyX);
  // Up/down push, turned around if F was pressed
  let py = axis(joyY) * ySign;
  // Without the Arduino, the arrow keys or WASD push instead
  if (!ready) {
    // Right minus left
    px = (keyIsDown(RIGHT_ARROW) || keyIsDown(68) ? 1 : 0) - (keyIsDown(LEFT_ARROW) || keyIsDown(65) ? 1 : 0);
    // Down minus up
    py = (keyIsDown(DOWN_ARROW) || keyIsDown(83) ? 1 : 0) - (keyIsDown(UP_ARROW) || keyIsDown(87) ? 1 : 0);
  }
  // Turn the ship to face the push, if there is one
  if (px !== 0 || py !== 0) ship.angle = Math.atan2(py, px);
  // Add thrust in the push direction: harder push, more thrust
  ship.vx += px * THRUST * f;
  // Same for up/down
  ship.vy += py * THRUST * f;
  // Lose a little speed every frame
  ship.vx *= Math.pow(DRAG, f);
  // Same for up/down
  ship.vy *= Math.pow(DRAG, f);
  // Current speed
  const sp = Math.hypot(ship.vx, ship.vy);
  // Slow down to the top speed if faster
  if (sp > MAX_SPEED) {
    // Scale sideways speed down
    ship.vx *= MAX_SPEED / sp;
    // Scale up/down speed down
    ship.vy *= MAX_SPEED / sp;
  }
  // Move, wrapping from one edge to the other
  ship.x = (ship.x + ship.vx * f + W) % W;
  // Same for up/down
  ship.y = (ship.y + ship.vy * f + H) % H;
}

// Fires one shot forward every 220 ms; shot size and color follow weapon power
function autoFire() {
  // Not time yet
  if (clock < nextShot) return;
  // Time of the next shot
  nextShot = clock + FIRE_MS;
  // Add a shot at the ship's nose, moving in the facing direction plus the ship's own speed
  shots.push({ x: ship.x + Math.cos(ship.angle) * 16, y: ship.y + Math.sin(ship.angle) * 16, vx: Math.cos(ship.angle) * SHOT_SPEED + ship.vx, vy: Math.sin(ship.angle) * SHOT_SPEED + ship.vy, life: 70 });
  // A short laser chirp: 400 Hz at zero weapon power up to 1200 Hz at full power
  beep(Math.round(400 + 800 * weapon), 25);
}

// Damage of one shot: 1 at zero weapon power up to 4 at full power
function shotDamage() {
  // Grows in a straight line with the weapon power
  return 1 + 3 * weapon;
}

// Adds a big rock from a random edge, faster as the game goes on
function spawnRocks() {
  // Not time yet, or too many rocks already
  if (clock < nextRock || rocks.length >= MAX_ROCKS) return;
  // A new rock every 2.2 s at first, down to every 0.7 s after a minute and a half
  nextRock = clock + Math.max(700, 2200 - score * 15);
  // Pick an edge: 0 top, 1 right, 2 bottom, 3 left
  const edge = Math.floor(random(4));
  // Starting spot along that edge
  const x = edge === 1 ? W + 40 : edge === 3 ? -40 : random(W);
  // Starting height along that edge
  const y = edge === 0 ? -40 : edge === 2 ? H + 40 : random(H);
  // Head roughly toward the middle
  const a = Math.atan2(H / 2 - y, W / 2 - x) + random(-0.5, 0.5);
  // Add the rock
  addRock(x, y, a, random(1, 2.2), 2);
}

// Adds a rock of the given size moving at angle a with the given speed; its outline is a bumpy circle
function addRock(x, y, a, speed, size) {
  // Twelve bumps between 75 and 115 percent of the radius
  const bumps = Array.from({ length: 12 }, () => random(0.75, 1.15));
  // Add it
  rocks.push({ x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, size, r: SIZES[size].r, hp: SIZES[size].hp, angle: 0, spin: random(-0.03, 0.03), bumps });
}

// Moves the shots and checks if they hit a rock
function updateShots(f, now) {
  // Go backward so removing a shot does not skip the next one
  for (let i = shots.length - 1; i >= 0; i--) {
    // This shot
    const s = shots[i];
    // Move it sideways
    s.x += s.vx * f;
    // Move it up or down
    s.y += s.vy * f;
    // Use up its life
    s.life -= f;
    // Remove it when its life is over or it leaves the screen
    if (s.life <= 0 || s.x < 0 || s.x > W || s.y < 0 || s.y > H) {
      // Remove it
      shots.splice(i, 1);
      // Next shot
      continue;
    }
    // Find a rock it is inside
    const j = rocks.findIndex((r) => dist(s.x, s.y, r.x, r.y) < r.r);
    // None: keep going
    if (j < 0) continue;
    // The shot is used up
    shots.splice(i, 1);
    // Damage the rock
    rocks[j].hp -= shotDamage();
    // A few sparks where it hit
    burst(s.x, s.y, 4, [255, 200, 120]);
    // Break the rock if it has no hit points left
    if (rocks[j].hp <= 0) breakRock(j, now, true);
  }
}

// Breaks rock number j: points, sparks, LED flash and a boom; big and medium rocks split into two smaller ones
function breakRock(j, now, split) {
  // The rock
  const r = rocks[j];
  // Remove it
  rocks.splice(j, 1);
  // Points for its size
  score += SIZES[r.size].points;
  // Sparks, more for bigger rocks
  burst(r.x, r.y, 8 + r.size * 8, [255, 150, 40]);
  // Orange LED flash for 0.12 s
  flash([255, 90, 0], now, 120);
  // Explosion note: lower for bigger rocks
  beep(SIZES[r.size].hz, 90);
  // Split into two smaller rocks, unless this was the smallest or the shockwave broke it
  if (split && r.size > 0) {
    // Direction the rock was moving
    const a = Math.atan2(r.vy, r.vx);
    // One piece turned one way
    addRock(r.x, r.y, a + 0.6, Math.hypot(r.vx, r.vy) * 1.3, r.size - 1);
    // The other piece turned the other way
    addRock(r.x, r.y, a - 0.6, Math.hypot(r.vx, r.vy) * 1.3, r.size - 1);
  }
}

// Moves the rocks, wraps them around the edges, and checks if one hits the ship
function updateRocks(f, now) {
  // Each rock
  for (let i = rocks.length - 1; i >= 0; i--) {
    // This rock
    const r = rocks[i];
    // Move it sideways, wrapping with an 80-pixel margin so it slides fully off before coming back
    r.x = ((r.x + r.vx * f + 80) % (W + 160) + (W + 160)) % (W + 160) - 80;
    // Same for up/down
    r.y = ((r.y + r.vy * f + 80) % (H + 160) + (H + 160)) % (H + 160) - 80;
    // Spin it
    r.angle += r.spin * f;
    // It touches the ship and the ship is not in its safe time
    if (now >= safeUntil && dist(r.x, r.y, ship.x, ship.y) < r.r + SHIP_R) {
      // The rock breaks
      breakRock(i, now, true);
      // The ship is hurt
      hurtShip(now);
      // Stop if the game just ended
      if (state !== 'play') return;
    }
  }
}

// A rock hit the ship: the shield takes off part of the damage
function hurtShip(now) {
  // Damage: 30 with no shield, down to 6 with a full shield
  const damage = Math.round(HIT_DAMAGE * (1 - SHIELD_BLOCK * (1 - weapon)));
  // Take it off the hull
  ship.hull -= damage;
  // One second without hits
  safeUntil = now + SAFE_MS;
  // Red screen flash for 0.3 s
  hitUntil = now + 300;
  // Bright red LED for 0.5 s
  flash([255, 0, 0], now, 500);
  // Low 120 Hz buzz for 0.25 s
  beep(120, 250);
  // No hull left: game over
  if (ship.hull <= 0) gameOver();
}

// Starts the shockwave if it has recharged: every rock near the ship breaks without splitting
function tryShockwave(now) {
  // Not recharged yet
  if (now < waveReadyAt) return;
  // Usable again in 8 s
  waveReadyAt = now + WAVE_COOLDOWN_MS;
  // Start the ring at the ship
  wave = { x: ship.x, y: ship.y, r: 0 };
  // White LED flash
  flash([255, 255, 255], now, 300);
  // High whoosh note
  beep(1500, 150);
}

// Grows the shockwave ring and breaks the rocks it reaches
function updateWave(f, now) {
  // No ring running
  if (!wave) return;
  // Grow 12 pixels per frame
  wave.r += 12 * f;
  // Break every rock the ring has reached
  for (let i = rocks.length - 1; i >= 0; i--) if (dist(rocks[i].x, rocks[i].y, wave.x, wave.y) < wave.r) breakRock(i, now, false);
  // The ring is done at its full size
  if (wave.r > WAVE_RADIUS) wave = null;
}

// Adds n sparks of a color at a spot
function burst(x, y, n, c) {
  // Each spark
  for (let i = 0; i < n; i++) sparks.push({ x, y, vx: random(-4, 4), vy: random(-4, 4), life: 1, c });
}

// Moves and fades the sparks
function updateSparks(f) {
  // Each spark
  for (const s of sparks) {
    // Move sideways
    s.x += s.vx * f;
    // Move up or down
    s.y += s.vy * f;
    // Fade
    s.life -= 0.035 * f;
  }
  // Keep only sparks that have not faded
  sparks = sparks.filter((s) => s.life > 0);
}

// Starts a new game
function startGame() {
  // Show the game
  state = 'play';
  // Score back to 0
  score = 0;
  // New ship in the middle, pointing up
  ship = { x: W / 2, y: H / 2, vx: 0, vy: 0, angle: -Math.PI / 2, hull: START_HULL };
  // Clear the shots
  shots = [];
  // Clear the rocks
  rocks = [];
  // Clear the sparks
  sparks = [];
  // First rock in 0.5 s
  nextRock = clock + 500;
  // Shockwave ready
  waveReadyAt = 0;
  // Two seconds without hits to get going
  safeUntil = millis() + 2000;
  // A rising start note
  beep(784, 120);
}

// Ends the game
function gameOver() {
  // Show the game-over screen
  state = 'over';
  // Keep the best score
  best = Math.max(best, score);
  // A big explosion where the ship was
  burst(ship.x, ship.y, 60, [255, 120, 40]);
  // A long low 80 Hz note
  beep(80, 700);
}

// The joystick button (or space): start a game, or the shockwave while playing
function stickPressed() {
  // On the start or game-over screen, start a game
  if (state !== 'play') startGame();
  // While playing, the shockwave
  else tryShockwave(millis());
}

// Sets the LED flash color and how long it lasts
function flash(color, now, ms) {
  // The color
  flashColor = color;
  // When it ends
  flashUntil = now + ms;
}

// Queues a note for the buzzer and shows it on the page; louder events replace quieter ones
function beep(hz, ms) {
  // A laser chirp does not cut off a longer sound waiting to be sent
  if (ms < 50 && pendingTone && pendingTone.ms >= 50) return;
  // Show the note on the page for 0.4 s
  lastNote = hz;
  // When the label disappears
  noteUntil = millis() + 400;
  // Queue it unless sound is off
  if (!muted) pendingTone = { hz, ms };
}

// The LED color right now: a flash after an event, otherwise the shield/weapon split from blue to red
function ledColor(now) {
  // A flash wins
  if (now < flashUntil) return flashColor;
  // A slow wave from 0 to 1 and back
  const wave = 0.5 + 0.5 * Math.sin(now / 400);
  // Start screen: breathing cyan
  if (state === 'ready') return [0, Math.round(60 * wave), Math.round(140 * wave)];
  // Game over: breathing red
  if (state === 'over') return [Math.round(140 * wave), 0, 0];
  // Blink red while the ship is in its safe time after a hit
  if (now < safeUntil && Math.floor(now / 120) % 2 === 0) return [0, 0, 0];
  // Weapon power shows as red, shield power as blue
  return [Math.round(180 * weapon), 0, Math.round(180 * (1 - weapon))];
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
    status = 'serial' in navigator ? 'Not connected: arrow keys / WASD fly, Q / E set power, Space = shockwave.' : 'This browser has no Web Serial. Use Chrome or Edge.';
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
  // Knob 0 to 1023 becomes weapon power 0 to 1 (and shield power 1 to 0)
  weapon = knob / 1023;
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
  // M switches the buzzer sounds off and on
  if (key === 'm' || key === 'M') muted = !muted;
  // F turns the joystick's up/down the other way
  if (key === 'f' || key === 'F') ySign = -ySign;
  // Without the knob, Q moves power toward the shield
  if (!ready && (key === 'q' || key === 'Q')) weapon = Math.max(0, Math.round((weapon - 0.1) * 10) / 10);
  // And E moves power toward the weapons
  if (!ready && (key === 'e' || key === 'E')) weapon = Math.min(1, Math.round((weapon + 0.1) * 10) / 10);
  // Stop space and the arrow keys from scrolling the page
  return !(key === ' ' || [UP_ARROW, DOWN_ARROW, LEFT_ARROW, RIGHT_ARROW].includes(keyCode));
}

// Runs when the mouse is clicked
function mousePressed() {
  // A click on the canvas starts a game from the start or game-over screen
  if (state !== 'play' && mouseX >= 0 && mouseX <= W && mouseY >= 0 && mouseY <= H) startGame();
}

// Draws space, the stars, and the red flash after a hit
function drawBackground(now) {
  // Deep blue-black
  background(6, 8, 20);
  // No outline
  noStroke();
  // Each star
  for (const s of stars) {
    // Its brightness
    fill(s.b);
    // A tiny dot
    circle(s.x, s.y, 2);
  }
  // Red flash after a hit, fading out
  if (now < hitUntil) {
    // Red, more see-through as it ends
    fill(255, 30, 30, ((hitUntil - now) / 300) * 110);
    // Cover the screen
    rect(0, 0, W, H);
  }
}

// Draws one rock as a bumpy gray outline
function drawRock(r) {
  // Save the drawing settings
  push();
  // Move to the rock
  translate(r.x, r.y);
  // Turn it
  rotate(r.angle);
  // Dark fill
  fill(45, 42, 50);
  // Light gray outline
  stroke(170, 165, 180);
  // Medium outline
  strokeWeight(2);
  // Start the outline
  beginShape();
  // One corner per bump, evenly around the circle
  for (let i = 0; i < r.bumps.length; i++) vertex(Math.cos((i / r.bumps.length) * TWO_PI) * r.r * r.bumps[i], Math.sin((i / r.bumps.length) * TWO_PI) * r.r * r.bumps[i]);
  // Close the outline
  endShape(CLOSE);
  // Restore the drawing settings
  pop();
}

// Draws the shots: bigger and redder with more weapon power
function drawShots() {
  // No outline
  noStroke();
  // Glow
  drawingContext.shadowBlur = 12;
  // Shot color from blue (weak) to red (strong)
  const c = [Math.round(80 + 175 * weapon), 120, Math.round(255 - 175 * weapon)];
  // Glow color
  drawingContext.shadowColor = `rgb(${c.join(',')})`;
  // Fill color
  fill(c[0], c[1], c[2]);
  // Each shot: 3 pixels across at zero weapon power up to 9 at full power
  for (const s of shots) circle(s.x, s.y, 3 + 6 * weapon);
  // Glow off
  drawingContext.shadowBlur = 0;
}

// Draws the sparks
function drawSparks() {
  // No outline
  noStroke();
  // Each spark
  for (const s of sparks) {
    // Its color, fading out
    fill(s.c[0], s.c[1], s.c[2], 255 * s.life);
    // Smaller as it fades
    circle(s.x, s.y, 2 + 4 * s.life);
  }
}

// Draws the shockwave ring
function drawWave() {
  // No ring running
  if (!wave) return;
  // No fill
  noFill();
  // White, fading as it grows
  stroke(255, 255, 255, 255 * (1 - wave.r / WAVE_RADIUS));
  // Thick
  strokeWeight(6);
  // The ring
  circle(wave.x, wave.y, wave.r * 2);
}

// Draws the ship, its flame, and its shield bubble
function drawShip(now) {
  // Blink while safe after a hit
  if (now < safeUntil && Math.floor(now / 120) % 2 === 0) return;
  // Save the drawing settings
  push();
  // Move to the ship
  translate(ship.x, ship.y);
  // Shield bubble: thicker and brighter with more shield power
  noFill();
  // Light blue, more opaque with more shield
  stroke(90, 170, 255, 60 + 180 * (1 - weapon));
  // 1 to 8 pixels thick
  strokeWeight(1 + 7 * (1 - weapon));
  // The bubble
  circle(0, 0, SHIP_R * 2 + 18);
  // Turn to the facing direction
  rotate(ship.angle);
  // Flame when moving: orange, longer when faster
  if (Math.hypot(ship.vx, ship.vy) > 0.5) {
    // No outline
    noStroke();
    // Orange
    fill(255, 150, 40);
    // Flame behind the ship
    triangle(-10, -5, -10, 5, -10 - Math.hypot(ship.vx, ship.vy) * 3, 0);
  }
  // White ship
  fill(235, 240, 255);
  // No outline
  noStroke();
  // Arrow shape pointing forward
  triangle(16, 0, -10, -10, -10, 10);
  // Restore the drawing settings
  pop();
}

// Draws the score, hull, power split, shockwave and readouts
function drawHud(now) {
  // No outline
  noStroke();
  // White
  fill(255);
  // Score at the top left
  textAlign(LEFT, TOP);
  // Big
  textSize(32);
  // Score
  text(score, 20, 14);
  // Small
  textSize(13);
  // Best score
  text('best ' + best, 22, 52);
  // Status in the middle at the top
  textAlign(CENTER, TOP);
  // Gray
  fill(170);
  // Status line
  text(status, W / 2, 12);
  // Hull label at the top right
  textAlign(RIGHT, TOP);
  // White
  fill(230);
  // Hull number
  text('hull ' + Math.max(0, ship.hull), W - 20, 16);
  // Hull bar background
  fill(50);
  // Bar
  rect(W - 180, 36, 160, 10, 5);
  // Green to red as the hull drops
  fill(lerpColor(color(240, 60, 50), color(70, 220, 110), constrain(ship.hull / START_HULL, 0, 1)));
  // Filled part
  rect(W - 180, 36, 160 * constrain(ship.hull / START_HULL, 0, 1), 10, 5);
  // Power split label at the bottom left
  textAlign(LEFT, BASELINE);
  // Light text
  fill(220);
  // Small
  textSize(12);
  // Label with the knob reading and its voltage, or the keys without the Arduino
  text(knob === null ? 'shield | weapons (Q / E keys)' : `shield | weapons (knob ${knob} = ${(knob * 5 / 1023).toFixed(2)} V)`, 20, H - 46);
  // Shield part of the bar: blue
  fill(60, 140, 255);
  // From the left
  rect(20, H - 38, 200 * (1 - weapon), 10);
  // Weapon part of the bar: red
  fill(255, 70, 60);
  // Rest of the bar
  rect(20 + 200 * (1 - weapon), H - 38, 200 * weapon, 10);
  // Light text
  fill(220);
  // Damage per shot and per hit
  text(`shot damage ${shotDamage().toFixed(1)}   hit damage ${Math.round(HIT_DAMAGE * (1 - SHIELD_BLOCK * (1 - weapon)))}`, 20, H - 14);
  // Shockwave state
  text(now < waveReadyAt ? 'shockwave ' + Math.ceil((waveReadyAt - now) / 1000) + ' s' : 'shockwave ready (press stick / Space)', 300, H - 30);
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
}

// Draws the start or game-over screen
function drawOverlay() {
  // Dark see-through layer
  fill(0, 0, 0, 150);
  // No outline
  noStroke();
  // Cover the screen
  rect(0, 0, W, H);
  // Centered text
  textAlign(CENTER, CENTER);
  // Light text
  fill(255);
  // Big
  textSize(56);
  // Title or game over
  text(state === 'ready' ? 'Glow Shooter' : 'Game over', W / 2, H / 2 - 90);
  // Medium
  textSize(18);
  // Instructions or score
  text(state === 'ready' ? 'Push the joystick to fly. You fire automatically. Break the rocks.' : `Score ${score}    Best ${best}`, W / 2, H / 2 - 20);
  // Start hint
  text('Press the joystick, Space, or click to ' + (state === 'ready' ? 'start' : 'play again'), W / 2, H / 2 + 16);
  // Gray
  fill(180);
  // Small
  textSize(14);
  // Help line
  text('Knob: left = strong shield, right = strong weapons   Press stick in game = shockwave   M = mute   F = flip up/down', W / 2, H / 2 + 70);
}
