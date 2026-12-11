// GlowPad Missions: two training games for the GlowPad controller.
// Car mission: work a car's touchscreen without looking at a keyboard: stick picks a tile, knob sets values, press toggles.
// Server mission: keep a rack of 8 servers running: stick picks a server, knob picks a fix, press runs it.
// The real RGB LED shows the state (light color, drive mode, server health) and the buzzer beeps for every event.

// Canvas width in pixels
const W = 900;
// Canvas height in pixels
const H = 600;
// Serial speed; must match Serial.begin(115200) in the firmware (glow_ninja.ino or glow_shooter.ino)
const BAUD_RATE = 115200;
// Joystick reading at rest
const JOY_CENTER = 512;
// A push past half of the stick's travel counts as one step in that direction
const STEP_PUSH = 0.5;
// The stick must come back under this before the next step, so one push is one step
const NEUTRAL_PUSH = 0.3;
// Length of one mission, in milliseconds
const MISSION_MS = 60000;
// Shortest time between two LED color lines sent to the Arduino, in milliseconds
const COLOR_GAP_MS = 40;

// The serial port object from the p5.webserial library
let port;
// The Connect / Disconnect button
let connectBtn;
// True after the first line arrives from the Arduino
let ready = false;
// Status message shown at the bottom
let status = '';
// Latest joystick X reading, 0 to 1023
let joyX = JOY_CENTER;
// Latest joystick Y reading, 0 to 1023
let joyY = JOY_CENTER;
// Press count from the previous line, or null before the first line
let lastPresses = null;
// Latest knob position from 0 to 1; Q and E set it without the Arduino
let knob = 0.5;
// True when the knob value comes from the real knob
let realKnob = false;
// Set to -1 to turn the joystick's up/down the other way
let ySign = 1;
// True while the stick is back near the middle, so the next push can count as a step
let stickNeutral = true;
// Input events waiting to be handled this frame: 'left', 'right', 'up', 'down' or 'press'
let events = [];

// Which screen is showing: 'home', 'car', 'server' or 'results'
let scene = 'home';
// Which mission card is chosen on the home screen: 0 car, 1 server
let homePick = 0;
// Real time when the running mission ends
let missionEnd = 0;
// Points in the running mission
let score = 0;
// Best score for each mission
let best = { car: 0, server: 0 };
// Which mission the results screen is about
let lastMission = 'car';
// Lines shown on the results screen
let resultLines = [];

// Color the LED flashes after an event
let flashColor = [0, 0, 0];
// Real time when the LED flash ends
let flashUntil = 0;
// Next note to send to the buzzer, or null
let pendingTone = null;
// The last LED color line sent
let lastColorLine = '';
// Real time the last LED color line was sent
let lastColorMs = 0;
// Message shown briefly in the middle of the screen
let toast = '';
// Real time when the message disappears
let toastUntil = 0;

// The car's tiles: name, kind ('knob' = set with the knob, 'toggle' = press to switch) and the setting it changes
const TILES = [
  // Cabin temperature, 16 to 28 degrees in half steps
  { name: 'Climate', kind: 'knob', key: 'temp' },
  // Speaker volume, 0 to 10
  { name: 'Volume', kind: 'knob', key: 'volume' },
  // Headlights on or off
  { name: 'Lights', kind: 'toggle', key: 'lights' },
  // Charge port open or closed
  { name: 'Charge port', kind: 'toggle', key: 'port' },
  // Drive mode: Chill, Standard or Sport
  { name: 'Drive mode', kind: 'knob', key: 'mode' },
  // Seat heater, 0 to 3
  { name: 'Seat heat', kind: 'knob', key: 'seat' },
];
// Names of the drive modes
const MODES = ['Chill', 'Standard', 'Sport'];
// The car's settings
let car = {};
// Which tile is highlighted, 0 to 5 (3 across, 2 down)
let tileIndex = 0;
// True while a tile's panel is open
let panelOpen = false;
// The current car mission: its text and a test that is true once it is done
let task = null;

// Server problems: label, the fix that solves it, LED color and screen color
const PROBLEMS = {
  // Running normally
  ok: { label: 'Healthy', fix: null, led: [0, 60, 0] },
  // Too hot: needs the fans turned up
  hot: { label: 'CPU overheating', fix: 0, led: [200, 120, 0] },
  // A program stopped: needs a restart
  crash: { label: 'Service crashed', fix: 1, led: [220, 40, 0] },
  // A disk is wearing out: move the work to another server
  disk: { label: 'Disk failing', fix: 2, led: [120, 0, 200] },
  // Left broken too long: offline until restarted
  down: { label: 'OFFLINE', fix: 1, led: [255, 0, 0] },
  // Starting up again after a restart
  reboot: { label: 'Restarting...', fix: null, led: [0, 60, 200] },
};
// The three fixes the knob chooses between
const FIXES = ['Fan boost', 'Restart', 'Migrate'];
// The 8 servers: name, problem, and when that problem started
let servers = [];
// Which server is selected, 0 to 7
let serverIndex = 0;
// Real time when the next problem appears
let nextIncident = 0;
// Sum of healthy-server fractions, for the uptime average
let uptimeSum = 0;
// Number of frames added to the uptime average
let uptimeFrames = 0;
// Problems fixed this mission
let fixes = 0;
// Wrong actions this mission
let mistakes = 0;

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
  connectBtn = createButton('Connect GlowPad');
  // Put it in the element with id "controls"
  connectBtn.parent('controls');
  // Open or close the port when it is clicked
  connectBtn.mousePressed(toggleConnection);
  // Use the browser's own sans-serif font
  textFont('system-ui');
}

// draw() runs about 60 times per second
function draw() {
  // Read the lines the Arduino has sent
  readSerial();
  // Turn stick pushes into step events
  stickToEvents();
  // Real time in milliseconds
  const now = millis();
  // Handle each waiting event in the current scene
  for (const e of events) handleEvent(e, now);
  // All events are handled
  events = [];
  // End the mission when time runs out
  if ((scene === 'car' || scene === 'server') && now >= missionEnd) endMission();
  // Update the car mission
  if (scene === 'car') updateCar(now);
  // Update the server mission
  if (scene === 'server') updateServers(now);
  // Draw the current scene
  if (scene === 'home') drawHome();
  // The car screen
  else if (scene === 'car') drawCar(now);
  // The server rack
  else if (scene === 'server') drawServers(now);
  // The results
  else drawResults();
  // Draw the message, the LED preview and the status line on top
  drawOverlay(now);
  // Send the LED color and any new note to the Arduino
  sendToArduino(now);
}

// Turns one joystick reading (0 to 1023) into a push from -1 to 1
function axis(raw) {
  // Offset from the middle as a fraction of half the range, kept between -1 and 1
  return constrain((raw - JOY_CENTER) / JOY_CENTER, -1, 1);
}

// Adds one step event each time the stick is pushed past half way, and waits for it to come back first
function stickToEvents() {
  // Only with the Arduino; the arrow keys make steps without it
  if (!ready) return;
  // Sideways push
  const px = axis(joyX);
  // Up/down push, flipped if F was pressed
  const py = axis(joyY) * ySign;
  // Back near the middle: the next push can count
  if (Math.abs(px) < NEUTRAL_PUSH && Math.abs(py) < NEUTRAL_PUSH) stickNeutral = true;
  // Not back yet, or not pushed far enough: no step
  if (!stickNeutral || Math.max(Math.abs(px), Math.abs(py)) < STEP_PUSH) return;
  // This push is used up until the stick comes back
  stickNeutral = false;
  // The bigger of the two pushes decides the direction
  if (Math.abs(px) > Math.abs(py)) events.push(px > 0 ? 'right' : 'left');
  // Up or down
  else events.push(py > 0 ? 'down' : 'up');
}

// Sends one event to the scene that is showing
function handleEvent(e, now) {
  // Home screen: pick a mission and start it
  if (scene === 'home') {
    // Left or right switches the card
    if (e === 'left' || e === 'right') {
      // Switch between 0 and 1
      homePick = 1 - homePick;
      // Click sound
      beep(880, 20);
    }
    // A press starts the chosen mission
    if (e === 'press') startMission(homePick === 0 ? 'car' : 'server', now);
  }
  // The car screen
  else if (scene === 'car') carEvent(e, now);
  // The server rack
  else if (scene === 'server') serverEvent(e, now);
  // Results screen: a press goes back home
  else if (e === 'press') scene = 'home';
}

// Starts a mission with a fresh score and a 60-second clock
function startMission(which, now) {
  // Show that mission
  scene = which;
  // Score back to 0
  score = 0;
  // Ends in 60 s
  missionEnd = now + MISSION_MS;
  // Start sound
  beep(784, 120);
  // Set up the car
  if (which === 'car') {
    // Default settings
    car = { temp: 20, volume: 4, lights: false, port: false, mode: 1, seat: 0 };
    // First tile highlighted
    tileIndex = 0;
    // No panel open
    panelOpen = false;
    // First task
    newTask();
  }
  // Set up the servers
  if (which === 'server') {
    // Eight healthy servers named node-01 to node-08
    servers = Array.from({ length: 8 }, (_, i) => ({ name: 'node-0' + (i + 1), state: 'ok', since: now }));
    // Top server selected
    serverIndex = 0;
    // First problem in 2 s
    nextIncident = now + 2000;
    // Reset the uptime average
    uptimeSum = 0;
    // No frames counted yet
    uptimeFrames = 0;
    // Nothing fixed yet
    fixes = 0;
    // No mistakes yet
    mistakes = 0;
  }
}

// Ends the mission and fills in the results screen
function endMission() {
  // Remember which mission it was
  lastMission = scene;
  // Keep the best score
  best[scene] = Math.max(best[scene], score);
  // Car results
  if (scene === 'car') resultLines = [`Tasks done: ${score}`, `Best: ${best.car}`];
  // Server results: uptime is the average share of healthy servers
  else resultLines = [`Score: ${score}   (fixes ${fixes}, mistakes ${mistakes})`, `Uptime: ${uptimePercent().toFixed(1)} %`, `Best: ${best.server}`];
  // Show the results
  scene = 'results';
  // Close any open panel
  panelOpen = false;
  // End sound
  beep(523, 300);
}

// ---------- Car mission ----------

// Picks a random task that is not already done
function newTask() {
  // Possible tasks: text and a test
  const pool = [
    // A temperature from 18 to 26 in half steps
    () => { const t = 18 + Math.floor(random(17)) * 0.5; return { text: `Set climate to ${t.toFixed(1)} °C`, done: () => car.temp === t }; },
    // A volume from 1 to 10
    () => { const v = 1 + Math.floor(random(10)); return { text: `Set volume to ${v}`, done: () => car.volume === v }; },
    // Lights the other way from now
    () => { const on = !car.lights; return { text: `Turn headlights ${on ? 'ON' : 'OFF'}`, done: () => car.lights === on }; },
    // Charge port the other way from now
    () => { const open = !car.port; return { text: `${open ? 'Open' : 'Close'} the charge port`, done: () => car.port === open }; },
    // A drive mode
    () => { const m = Math.floor(random(3)); return { text: `Set drive mode to ${MODES[m]}`, done: () => car.mode === m }; },
    // A seat heat level
    () => { const s = Math.floor(random(4)); return { text: `Set seat heat to ${s}`, done: () => car.seat === s }; },
  ];
  // Try until the new task is not already done
  do task = random(pool)(); while (task.done());
}

// Value a knob tile gets from the knob position (0 to 1)
function knobSetting(key) {
  // 16 to 28 degrees in 0.5 steps (25 steps)
  if (key === 'temp') return 16 + Math.round(knob * 24) * 0.5;
  // 0 to 10
  if (key === 'volume') return Math.round(knob * 10);
  // 0, 1 or 2
  if (key === 'mode') return Math.min(2, Math.floor(knob * 3));
  // 0 to 3
  return Math.min(3, Math.floor(knob * 4));
}

// Handles one event on the car screen
function carEvent(e, now) {
  // The highlighted tile
  const tile = TILES[tileIndex];
  // With a panel open
  if (panelOpen) {
    // A push in any direction closes the panel
    if (e !== 'press') panelOpen = false;
    // A press on a toggle tile switches it
    if (e === 'press' && tile.kind === 'toggle') {
      // Switch on/off or open/closed
      car[tile.key] = !car[tile.key];
      // Higher note for on, lower for off
      beep(car[tile.key] ? 988 : 659, 60);
    }
    // A press on a knob tile closes the panel
    if (e === 'press' && tile.kind === 'knob') panelOpen = false;
    // Done
    return;
  }
  // Tiles are 3 across: left and right move in a row
  if (e === 'left' && tileIndex % 3 > 0) tileIndex -= 1;
  // Right
  if (e === 'right' && tileIndex % 3 < 2) tileIndex += 1;
  // Up moves to the top row
  if (e === 'up' && tileIndex >= 3) tileIndex -= 3;
  // Down moves to the bottom row
  if (e === 'down' && tileIndex < 3) tileIndex += 3;
  // Click sound for each move
  if (e !== 'press') beep(880, 15);
  // A press opens the tile's panel
  if (e === 'press') {
    // Open it
    panelOpen = true;
    // Open sound
    beep(1175, 30);
  }
}

// While a knob tile's panel is open, the knob sets its value; checks the task
function updateCar(now) {
  // The highlighted tile
  const tile = TILES[tileIndex];
  // Only a knob tile with its panel open follows the knob
  if (panelOpen && tile.kind === 'knob') {
    // New value from the knob
    const v = knobSetting(tile.key);
    // A tick sound for each step, like a dial with clicks
    if (v !== car[tile.key]) beep(1500, 8);
    // Store it
    car[tile.key] = v;
  }
  // Task done: a point, a green flash, a chime and a new task
  if (task && task.done()) {
    // One point
    score += 1;
    // Green LED flash
    flash([0, 255, 60], now, 300);
    // High chime
    beep(1319, 120);
    // Message
    showToast('Done!', now);
    // Close the panel so a stray press cannot change the next task
    panelOpen = false;
    // Next task
    newTask();
  }
}

// ---------- Server mission ----------

// Makes problems appear and get worse, and keeps the uptime average
function updateServers(now) {
  // Time for a new problem
  if (now >= nextIncident) {
    // Healthy servers that can break
    const healthy = servers.filter((s) => s.state === 'ok');
    // Break one of them
    if (healthy.length > 0) {
      // Pick one at random
      const s = random(healthy);
      // Pick a problem at random
      s.state = random(['hot', 'crash', 'disk']);
      // Remember when it started
      s.since = now;
      // Alarm beep
      beep(660, 150);
    }
    // Next problem in 2.5 to 4.5 s
    nextIncident = now + random(2500, 4500);
  }
  // Check each server
  for (const s of servers) {
    // A problem left for 12 s takes the server offline
    if (['hot', 'crash', 'disk'].includes(s.state) && now - s.since > 12000) {
      // Offline
      s.state = 'down';
      // Low warning tone
      beep(220, 300);
    }
    // A restart finishes after 3 s
    if (s.state === 'reboot' && now - s.since > 3000) s.state = 'ok';
  }
  // Share of servers that are healthy this frame
  uptimeSum += servers.filter((s) => s.state === 'ok').length / servers.length;
  // One more frame counted
  uptimeFrames += 1;
}

// Average share of healthy servers so far, as a percent
function uptimePercent() {
  // 100 percent before any frame is counted
  return uptimeFrames === 0 ? 100 : (100 * uptimeSum) / uptimeFrames;
}

// Which fix the knob points at: 0, 1 or 2
function chosenFix() {
  // Thirds of the knob's turn
  return Math.min(2, Math.floor(knob * 3));
}

// Handles one event on the server screen
function serverEvent(e, now) {
  // Up selects the server above
  if (e === 'up' && serverIndex > 0) serverIndex -= 1;
  // Down selects the server below
  if (e === 'down' && serverIndex < servers.length - 1) serverIndex += 1;
  // Click for each move
  if (e === 'up' || e === 'down') beep(880, 15);
  // Only a press runs a fix
  if (e !== 'press') return;
  // The selected server
  const s = servers[serverIndex];
  // The fix the knob points at
  const fix = chosenFix();
  // Its problem
  const p = PROBLEMS[s.state];
  // The right fix for a problem
  if (p.fix !== null && p.fix === fix) {
    // Restarting takes 3 s; the other fixes work at once
    s.state = fix === 1 ? 'reboot' : 'ok';
    // Remember when
    s.since = now;
    // Ten points
    score += 10;
    // One more fix
    fixes += 1;
    // Green flash
    flash([0, 255, 60], now, 300);
    // Chime
    beep(1047, 100);
    // Message
    showToast(`${FIXES[fix]} fixed ${s.name}`, now);
    // Done
    return;
  }
  // Restarting a healthy server takes it down for 3 s for nothing
  if (s.state === 'ok' && fix === 1) {
    // Restarting
    s.state = 'reboot';
    // Remember when
    s.since = now;
  }
  // A wrong action costs 5 points
  score -= 5;
  // One more mistake
  mistakes += 1;
  // Red flash
  flash([255, 0, 0], now, 400);
  // Low buzz
  beep(150, 300);
  // Message
  showToast(s.state === 'reboot' ? `Unneeded restart of ${s.name}` : `${FIXES[fix]} does not fix "${p.label}"`, now);
}

// ---------- LED, buzzer and serial ----------

// Sets the LED flash color and how long it lasts
function flash(color, now, ms) {
  // The color
  flashColor = color;
  // When it ends
  flashUntil = now + ms;
}

// Queues a note for the buzzer; a short click never cuts off a longer sound that is waiting
function beep(hz, ms) {
  // Keep a longer waiting sound
  if (ms < 50 && pendingTone && pendingTone.ms >= 50) return;
  // Queue the note
  pendingTone = { hz, ms };
}

// Shows a short message in the middle of the screen for 1.2 s
function showToast(text, now) {
  // The message
  toast = text;
  // When it disappears
  toastUntil = now + 1200;
}

// The LED color right now, from the scene's state
function ledColor(now) {
  // A flash wins
  if (now < flashUntil) return flashColor;
  // A slow wave from 0 to 1 and back
  const wave = 0.5 + 0.5 * Math.sin(now / 400);
  // Home and results: breathing cyan
  if (scene === 'home' || scene === 'results') return [0, Math.round(60 * wave), Math.round(120 * wave)];
  // Server rack: the selected server's health color; offline blinks
  if (scene === 'server') {
    // The selected server's color
    const c = PROBLEMS[servers[serverIndex].state].led;
    // Offline: blink 4 times a second
    if (servers[serverIndex].state === 'down' && Math.floor(now / 125) % 2 === 0) return [0, 0, 0];
    // Steady color
    return c;
  }
  // Car with headlights on: white
  if (car.lights) return [200, 200, 200];
  // Charge port open: breathing green, like a charging light
  if (car.port) return [0, Math.round(40 + 160 * wave), 0];
  // Otherwise the drive mode: Chill blue, Standard teal, Sport red
  return [[0, 40, 160], [0, 120, 90], [200, 0, 0]][car.mode];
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
    // Wait for the Arduino's first line after it restarts
    ready = false;
    // Forget the old press count
    lastPresses = null;
    // Send the LED color again once ready
    lastColorLine = '';
    // Button text
    connectBtn.html('Connect GlowPad');
    // Status text
    status = 'serial' in navigator ? 'Not connected: arrow keys = stick, Space = press, Q / E = knob.' : 'This browser has no Web Serial. Use Chrome or Edge.';
    // Nothing to read
    return;
  }
  // Connected: the button closes the port
  connectBtn.html('Disconnect');
  // Show this until the first line arrives
  if (!ready) status = 'Connected, waiting for the GlowPad...';
  // Take one complete line; empty if none has arrived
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
  // Ignore broken lines
  if (parts.length !== 4 || parts.some(isNaN)) return;
  // Joystick X
  joyX = parts[0];
  // Joystick Y
  joyY = parts[1];
  // Knob 0 to 1023 becomes 0 to 1
  knob = parts[3] / 1023;
  // The knob is real now
  realKnob = true;
  // A change in the press count is a press
  if (lastPresses !== null && parts[2] !== lastPresses) events.push('press');
  // Remember the count
  lastPresses = parts[2];
  // The Arduino is running
  ready = true;
  // Tell the user
  status = 'Live: GlowPad stick, press and knob -> game; LED + buzzer <- game.';
}

// Runs when a key is pressed: the keyboard stands in for the GlowPad
function keyPressed() {
  // Arrow keys make step events
  if (keyCode === LEFT_ARROW) events.push('left');
  // Right
  if (keyCode === RIGHT_ARROW) events.push('right');
  // Up
  if (keyCode === UP_ARROW) events.push('up');
  // Down
  if (keyCode === DOWN_ARROW) events.push('down');
  // Space or Enter is a press
  if (key === ' ' || keyCode === ENTER) events.push('press');
  // Without the real knob, Q turns it down
  if (!realKnob && (key === 'q' || key === 'Q')) knob = Math.max(0, knob - 0.04);
  // And E turns it up
  if (!realKnob && (key === 'e' || key === 'E')) knob = Math.min(1, knob + 0.04);
  // F flips the joystick's up/down
  if (key === 'f' || key === 'F') ySign = -ySign;
  // Escape goes back home
  if (keyCode === ESCAPE) scene = 'home';
  // Stop space and the arrow keys from scrolling the page
  return !(key === ' ' || [UP_ARROW, DOWN_ARROW, LEFT_ARROW, RIGHT_ARROW].includes(keyCode));
}

// ---------- Drawing ----------

// Draws a rounded box with a fill color and an optional outline
function roundBox(x, y, w, h, fillColor, outline) {
  // The fill
  fill(fillColor);
  // Outline if given
  if (outline) stroke(outline); else noStroke();
  // Outline thickness
  strokeWeight(3);
  // The box with round corners
  rect(x, y, w, h, 14);
  // No outline for whatever comes next
  noStroke();
}

// The home screen: two mission cards
function drawHome() {
  // Dark background
  background(14, 17, 24);
  // White title
  fill(240);
  // Centered
  textAlign(CENTER, CENTER);
  // Big
  textSize(44);
  // Title
  text('GlowPad Missions', W / 2, 80);
  // Smaller
  textSize(17);
  // Gray
  fill(170);
  // Instructions
  text('Push the stick left or right to choose, press it to start. Each mission lasts 60 seconds.', W / 2, 128);
  // The two cards
  const cards = [['Car touchscreen', 'Do each task on the car screen:', 'stick = pick a tile, knob = set a value,', 'press = open / switch'], ['Server rack', 'Keep 8 servers running:', 'stick = pick a server, knob = pick a fix,', 'press = run the fix']];
  // Draw each card
  for (let i = 0; i < 2; i++) {
    // Card position
    const x = 90 + i * 380;
    // The chosen card has a bright outline
    roundBox(x, 180, 340, 300, i === homePick ? color(32, 40, 58) : color(24, 28, 38), i === homePick ? color(120, 190, 255) : null);
    // Card title
    fill(240);
    // Big
    textSize(28);
    // Title
    text(cards[i][0], x + 170, 230);
    // Description
    fill(185);
    // Normal size
    textSize(16);
    // Three description lines
    for (let k = 1; k < 4; k++) text(cards[i][k], x + 170, 290 + (k - 1) * 30);
    // Best score
    fill(120, 190, 255);
    // Best score line
    text('best ' + best[i === 0 ? 'car' : 'server'], x + 170, 440);
  }
}

// The car screen: a car seen from above on the left, six tiles on the right
function drawCar(now) {
  // Near-black screen
  background(10, 12, 16);
  // Mission banner and timer
  drawBanner('Task: ' + task.text, now);
  // Car body, seen from above
  roundBox(130, 150, 160, 330, color(70, 76, 88));
  // Windshield
  roundBox(148, 205, 124, 60, color(30, 40, 55));
  // Rear window
  roundBox(148, 395, 124, 45, color(30, 40, 55));
  // Headlight color: bright yellow when on, gray when off
  const hl = car.lights ? color(255, 240, 160) : color(90);
  // Light beams when on
  if (car.lights) {
    // See-through yellow
    fill(255, 240, 160, 50);
    // Left beam
    triangle(150, 152, 100, 60, 200, 60);
    // Right beam
    triangle(270, 152, 220, 60, 320, 60);
  }
  // Headlight color
  fill(hl);
  // Left headlight
  rect(145, 152, 30, 10, 4);
  // Right headlight
  rect(245, 152, 30, 10, 4);
  // Charge port: green when open, dark when closed
  fill(car.port ? color(60, 230, 90) : color(40));
  // Port on the rear left
  rect(124, 420, 10, 24, 3);
  // Seat heat: orange dots, one per level
  for (let i = 0; i < 3; i++) {
    // Lit dots up to the level
    fill(i < car.seat ? color(255, 140, 40) : color(50));
    // Dot on the driver's seat
    circle(185 + i * 16, 320, 10);
  }
  // Text under the car
  fill(200);
  // Centered
  textAlign(CENTER, CENTER);
  // Normal size
  textSize(16);
  // Drive mode and temperature
  text(`${MODES[car.mode]}  ·  ${car.temp.toFixed(1)} °C  ·  vol ${car.volume}`, 210, 510);
  // The six tiles
  for (let i = 0; i < TILES.length; i++) {
    // Tile position: 3 across, 2 down
    const x = 380 + (i % 3) * 170;
    // Row position
    const y = 150 + Math.floor(i / 3) * 170;
    // Highlighted tile has a blue outline
    roundBox(x, y, 150, 150, color(26, 30, 40), i === tileIndex ? color(80, 170, 255) : null);
    // Tile name
    fill(170);
    // Small
    textSize(15);
    // Name
    text(TILES[i].name, x + 75, y + 32);
    // Tile value
    fill(245);
    // Big
    textSize(28);
    // Value
    text(tileValue(TILES[i].key), x + 75, y + 88);
  }
  // The open panel
  if (panelOpen) drawPanel();
}

// The value text shown on a tile
function tileValue(key) {
  // Degrees
  if (key === 'temp') return car.temp.toFixed(1) + '°';
  // Volume number
  if (key === 'volume') return String(car.volume);
  // On or off
  if (key === 'lights') return car.lights ? 'ON' : 'OFF';
  // Open or closed
  if (key === 'port') return car.port ? 'OPEN' : 'CLOSED';
  // Mode name
  if (key === 'mode') return MODES[car.mode];
  // Seat level
  return String(car.seat);
}

// The panel over the tiles for the highlighted tile
function drawPanel() {
  // The highlighted tile
  const tile = TILES[tileIndex];
  // Panel box with a blue outline
  roundBox(380, 150, 490, 320, color(20, 26, 38), color(80, 170, 255));
  // Light text
  fill(245);
  // Centered
  textAlign(CENTER, CENTER);
  // Medium
  textSize(24);
  // Tile name
  text(tile.name, 625, 195);
  // Very big
  textSize(64);
  // Its value
  text(tileValue(tile.key), 625, 290);
  // Gray
  fill(170);
  // Small
  textSize(16);
  // How to use it
  text(tile.kind === 'knob' ? 'Turn the knob to set it. Press or push the stick to close.' : 'Press to switch. Push the stick to close.', 625, 400);
  // A knob bar under the value for knob tiles
  if (tile.kind === 'knob') {
    // Bar background
    fill(50);
    // Empty bar
    rect(475, 345, 300, 10, 5);
    // Blue
    fill(80, 170, 255);
    // Filled part = knob position
    rect(475, 345, 300 * knob, 10, 5);
  }
}

// The server rack screen: 8 servers on the left, the selected one's details and fixes on the right
function drawServers(now) {
  // Dark background
  background(12, 14, 20);
  // Banner with the score and time
  drawBanner(`Uptime ${uptimePercent().toFixed(1)} %`, now);
  // Rack frame
  roundBox(50, 95, 400, 480, color(30, 33, 42));
  // Each server
  for (let i = 0; i < servers.length; i++) {
    // This server
    const s = servers[i];
    // Its row position
    const y = 110 + i * 57;
    // Server body; the selected one has a blue outline
    roundBox(65, y, 370, 46, color(22, 24, 30), i === serverIndex ? color(80, 170, 255) : null);
    // Its status light color
    const c = PROBLEMS[s.state].led;
    // Offline lights blink
    const lit = s.state !== 'down' || Math.floor(now / 125) % 2 === 0;
    // Status light, brightened for the screen
    fill(lit ? color(Math.min(255, c[0] + 40), Math.min(255, c[1] + 40), Math.min(255, c[2] + 40)) : color(40));
    // The light
    circle(92, y + 23, 18);
    // Light text
    fill(225);
    // Left-aligned
    textAlign(LEFT, CENTER);
    // Normal size
    textSize(16);
    // Server name
    text(s.name, 115, y + 23);
    // Status text color: gray for healthy, white for problems
    fill(s.state === 'ok' ? 140 : 255);
    // Status text
    text(PROBLEMS[s.state].label, 230, y + 23);
  }
  // The selected server
  const sel = servers[serverIndex];
  // Details box
  roundBox(480, 95, 390, 190, color(24, 28, 38));
  // Light text
  fill(240);
  // Left-aligned
  textAlign(LEFT, TOP);
  // Big
  textSize(26);
  // Name
  text(sel.name, 505, 115);
  // Normal size
  textSize(17);
  // Gray
  fill(180);
  // Status
  text('Status: ' + PROBLEMS[sel.state].label, 505, 160);
  // How long the problem has lasted, if any
  if (['hot', 'crash', 'disk'].includes(sel.state)) text(`Goes offline in ${Math.max(0, 12 - (now - sel.since) / 1000).toFixed(1)} s`, 505, 190);
  // The guide to the fixes
  fill(130);
  // Small
  textSize(14);
  // Line 1
  text('Overheating → Fan boost    Crashed → Restart', 505, 228);
  // Line 2
  text('Disk failing → Migrate     Offline → Restart', 505, 250);
  // The three fixes; the knob chooses one
  for (let i = 0; i < FIXES.length; i++) {
    // Fix box; the chosen one has an orange outline
    roundBox(480, 305 + i * 75, 390, 62, i === chosenFix() ? color(48, 38, 26) : color(24, 28, 38), i === chosenFix() ? color(255, 170, 60) : null);
    // Light text
    fill(240);
    // Centered
    textAlign(CENTER, CENTER);
    // Medium
    textSize(22);
    // Fix name
    text(FIXES[i], 675, 336 + i * 75);
  }
  // Hint under the fixes
  fill(150);
  // Small
  textSize(14);
  // Hint
  text('Knob = choose a fix.  Press = run it on the selected server.', 675, 545);
}

// The results screen
function drawResults() {
  // Dark background
  background(14, 17, 24);
  // White
  fill(240);
  // Centered
  textAlign(CENTER, CENTER);
  // Big
  textSize(40);
  // Title
  text((lastMission === 'car' ? 'Car' : 'Server') + ' mission complete', W / 2, 170);
  // Medium
  textSize(24);
  // Each result line
  resultLines.forEach((l, i) => text(l, W / 2, 250 + i * 44));
  // Gray
  fill(170);
  // Small
  textSize(17);
  // Hint
  text('Press the stick (or Space) to go back', W / 2, 450);
}

// The banner at the top of a mission: the main text, the score and the time left
function drawBanner(main, now) {
  // Banner box
  roundBox(20, 20, W - 40, 56, color(28, 33, 46));
  // Light text
  fill(245);
  // Left-aligned
  textAlign(LEFT, CENTER);
  // Medium
  textSize(22);
  // Main text
  text(main, 40, 48);
  // Right-aligned
  textAlign(RIGHT, CENTER);
  // Score and seconds left
  text(`score ${score}   ${Math.max(0, Math.ceil((missionEnd - now) / 1000))} s`, W - 40, 48);
}

// The message, the LED preview and the status line, drawn over every scene
function drawOverlay(now) {
  // The short message
  if (now < toastUntil) {
    // Box behind it
    roundBox(W / 2 - 220, H / 2 - 30, 440, 60, color(0, 0, 0, 200));
    // White
    fill(255);
    // Centered
    textAlign(CENTER, CENTER);
    // Medium
    textSize(22);
    // The message
    text(toast, W / 2, H / 2);
  }
  // The LED color being sent
  const c = ledColor(now);
  // Glow in that color
  drawingContext.shadowColor = `rgb(${c[0]},${c[1]},${c[2]})`;
  // Glow size
  drawingContext.shadowBlur = 18;
  // LED color
  fill(c[0], c[1], c[2]);
  // LED preview in the bottom right corner
  circle(W - 30, H - 14, 14);
  // Glow off
  drawingContext.shadowBlur = 0;
  // Gray
  fill(140);
  // Left-aligned
  textAlign(LEFT, CENTER);
  // Small
  textSize(12);
  // Status line along the bottom
  text(status + `   knob ${(knob * 100).toFixed(0)} %`, 20, H - 12);
}
