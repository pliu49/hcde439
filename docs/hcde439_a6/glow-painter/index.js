// Glow Painter: steer a glowing brush with the Arduino joystick; the paint color shows on the real RGB LED.

// Joystick reading when the stick is let go: the middle of 0 to 1023
const JOY_CENTER = 512;
// Readings this close to the center count as "let go", because a real stick rests a little off 512
const DEAD_ZONE = 60;
// Fastest brush speed in pixels per frame, reached with the stick pushed all the way (6 px x 60 frames = 360 px per second)
const MAX_SPEED = 6;
// Paper (drawing area) position and size on the canvas
const PAPER_X = 20;
// Top edge of the paper
const PAPER_Y = 50;
// Paper width in pixels
const PAPER_W = 600;
// Paper height in pixels
const PAPER_H = 500;
// The six paint colors as [red, green, blue], 0 to 255 each
const PALETTE = [[255, 40, 40], [255, 150, 0], [255, 230, 0], [40, 220, 60], [30, 120, 255], [190, 60, 255]];
// Names of the six colors, shown on the page
const NAMES = ['red', 'orange', 'yellow', 'green', 'blue', 'purple'];
// How bright the LED is while the pen is up: 25 percent of the paint color
const PEN_UP_LEVEL = 0.25;
// How long the LED flashes white after clearing the paper, in milliseconds
const FLASH_MS = 400;
// Shortest time between two color lines sent to the Arduino, in milliseconds
const SEND_GAP_MS = 50;
// Smallest and largest brush sizes in pixels
const MIN_SIZE = 4;
// Largest brush size in pixels
const MAX_SIZE = 40;

// Off-screen picture that keeps everything painted so far
let paper;
// Brush position on the paper, starting in the middle
let brushX = PAPER_W / 2;
// Brush height position on the paper
let brushY = PAPER_H / 2;
// Brush position in the previous frame, so a line can be drawn between the two
let prevX = brushX;
// Previous height position
let prevY = brushY;
// Whether the pen is touching the paper (painting) or lifted (only moving)
let penDown = false;
// Which palette color is in use, 0 to 5
let colorIndex = 4;
// Brush size in pixels
let brushSize = 12;
// When the LED white flash ends, in milliseconds since the page started
let flashUntil = 0;
// Set to -1 to turn the Y axis the other way if the joystick module is mounted differently
let ySign = 1;

// Latest joystick X reading from the Arduino, 0 to 1023
let joyX = JOY_CENTER;
// Latest joystick Y reading from the Arduino, 0 to 1023
let joyY = JOY_CENTER;
// Latest button press count from the Arduino
let presses = 0;
// Press count from the previous line, or null before the first line
let lastPresses = null;

// Serial speed; must match Serial.begin() in the firmware
const BAUD_RATE = 9600;
// The serial port object from the p5.webserial library
let port;
// The Connect / Disconnect button
let connectBtn;
// True after the first joystick line arrives, which means the Arduino has finished restarting
let ready = false;
// The last color line sent, so the same line is not sent again and again
let lastSent = '';
// Time the last color line was sent
let lastSendMs = 0;
// Status message shown on the page
let status = 'Not connected. Click "Connect Arduino" (Chrome or Edge).';

// setup() runs once when the page loads
function setup() {
  // Make the canvas 900 x 580 pixels
  const canvas = createCanvas(900, 580);
  // Put it inside the element with id "stage"
  canvas.parent('stage');
  // Make the off-screen paper the size of the drawing area
  paper = createGraphics(PAPER_W, PAPER_H);
  // Start with blank dark paper
  clearPaper();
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
  // Use a monospace font for the readouts
  textFont('monospace');
  // Warn if this browser has no Web Serial
  if (!('serial' in navigator)) status = 'This browser has no Web Serial. Use Chrome or Edge.';
}

// draw() runs about 60 times per second
function draw() {
  // Dark page background
  background(15, 18, 24);
  // Read every complete line the Arduino has sent
  readSerial();
  // Move the brush with the joystick (or the arrow keys when no Arduino is connected)
  moveBrush();
  // Paint on the paper if the pen is down
  paint();
  // Show the paper
  image(paper, PAPER_X, PAPER_Y);
  // Show where the brush is
  drawBrush();
  // Show the palette, the LED and the joystick readout on the right
  drawPanel();
  // Send the LED color to the Arduino
  sendColor();
}

// Turns one joystick reading (0 to 1023) into a brush speed in pixels per frame
function axisSpeed(raw) {
  // How far the stick is from its resting point: -512 to +511
  const offset = raw - JOY_CENTER;
  // Inside the dead zone the brush stays still
  if (Math.abs(offset) < DEAD_ZONE) return 0;
  // Otherwise the speed grows with the offset, up to MAX_SPEED at the end of the stick's travel
  return (offset / JOY_CENTER) * MAX_SPEED;
}

// Updates the brush position from the joystick or the arrow keys
function moveBrush() {
  // Remember where the brush was
  prevX = brushX;
  // Remember the previous height position too
  prevY = brushY;
  // Speed from the joystick X axis
  let dx = axisSpeed(joyX);
  // Speed from the joystick Y axis, flipped if needed
  let dy = axisSpeed(joyY) * ySign;
  // With no Arduino, the arrow keys move the brush so the page can still be tried
  if (!ready) {
    // Left arrow moves left, right arrow moves right
    dx = (keyIsDown(RIGHT_ARROW) ? MAX_SPEED : 0) - (keyIsDown(LEFT_ARROW) ? MAX_SPEED : 0);
    // Down arrow moves down, up arrow moves up
    dy = (keyIsDown(DOWN_ARROW) ? MAX_SPEED : 0) - (keyIsDown(UP_ARROW) ? MAX_SPEED : 0);
  }
  // Move and keep the brush on the paper
  brushX = constrain(brushX + dx, 0, PAPER_W);
  // Same for the height position
  brushY = constrain(brushY + dy, 0, PAPER_H);
}

// Paints a line from the previous brush position to the new one while the pen is down
function paint() {
  // Nothing to paint while the pen is up
  if (!penDown) return;
  // The current paint color
  const c = PALETTE[colorIndex];
  // Give the line a soft glow in the same color
  paper.drawingContext.shadowColor = `rgb(${c[0]},${c[1]},${c[2]})`;
  // Glow size grows with the brush
  paper.drawingContext.shadowBlur = brushSize;
  // Line color
  paper.stroke(c[0], c[1], c[2]);
  // Line thickness
  paper.strokeWeight(brushSize);
  // Round ends, so a brush that stands still leaves a dot
  paper.strokeCap(ROUND);
  // Draw the line
  paper.line(prevX, prevY, brushX, brushY);
}

// Fills the paper with its dark background color, removing all painting
function clearPaper() {
  // Turn the glow off so the background is flat
  paper.drawingContext.shadowBlur = 0;
  // Dark blue-gray paper
  paper.background(24, 28, 38);
}

// Draws the brush ring on top of the paper
function drawBrush() {
  // The current paint color
  const c = PALETTE[colorIndex];
  // Filled when the pen is down, empty when it is up
  if (penDown) fill(c[0], c[1], c[2]); else noFill();
  // White outline
  stroke(255);
  // Thin outline
  strokeWeight(2);
  // Draw the ring at the brush position on the canvas
  circle(PAPER_X + brushX, PAPER_Y + brushY, brushSize + 6);
  // Paper frame color
  stroke(70, 80, 100);
  // No fill for the frame
  noFill();
  // Frame around the paper
  rect(PAPER_X, PAPER_Y, PAPER_W, PAPER_H);
}

// Works out the LED color: the paint color, dimmed while the pen is up, or white just after clearing
function ledColor() {
  // White flash right after clearing
  if (millis() < flashUntil) return [255, 255, 255];
  // Full color while painting, a quarter of it while the pen is up
  const level = penDown ? 1 : PEN_UP_LEVEL;
  // Scale each of red, green and blue and round to whole numbers
  return PALETTE[colorIndex].map((v) => Math.round(v * level));
}

// Finds which palette swatch is at a canvas position, or -1 if none
function swatchAt(x, y) {
  // Check each of the six swatches
  for (let i = 0; i < PALETTE.length; i++) {
    // Left edge of swatch i: three per row, 75 pixels apart
    const sx = 650 + (i % 3) * 75;
    // Top edge: two rows, 75 pixels apart
    const sy = 70 + Math.floor(i / 3) * 75;
    // Is the position inside this 60 x 60 swatch?
    if (x >= sx && x <= sx + 60 && y >= sy && y <= sy + 60) return i;
  }
  // Not on a swatch
  return -1;
}

// Draws the palette, the LED preview, the joystick readout and the help text
function drawPanel() {
  // No outlines for text
  noStroke();
  // Light text
  fill(230);
  // Text size for headings
  textSize(14);
  // Left-aligned text
  textAlign(LEFT, BASELINE);
  // Palette heading
  text('Paint color (click, or 1-6)', 650, 60);
  // Draw each swatch
  for (let i = 0; i < PALETTE.length; i++) {
    // Swatch left edge
    const sx = 650 + (i % 3) * 75;
    // Swatch top edge
    const sy = 70 + Math.floor(i / 3) * 75;
    // The chosen swatch gets a white outline
    if (i === colorIndex) stroke(255); else noStroke();
    // Thick outline
    strokeWeight(3);
    // Swatch color
    fill(PALETTE[i][0], PALETTE[i][1], PALETTE[i][2]);
    // Draw the swatch
    rect(sx, sy, 60, 60, 8);
  }
  // The color being sent to the real LED
  const led = ledColor();
  // Glow in the LED's color
  drawingContext.shadowColor = `rgb(${led[0]},${led[1]},${led[2]})`;
  // Glow size
  drawingContext.shadowBlur = 30;
  // LED color
  fill(led[0], led[1], led[2]);
  // No outline
  noStroke();
  // Draw the LED preview
  circle(690, 250, 50);
  // Turn the glow off for everything else
  drawingContext.shadowBlur = 0;
  // Light text
  fill(230);
  // Smaller text
  textSize(12);
  // LED label with the exact numbers sent
  text(`Real LED: ${led.join(', ')}`, 730, 246);
  // Pen state under it
  text(penDown ? 'Pen DOWN (painting)' : 'Pen up (moving)', 730, 264);
  // Joystick box background
  fill(30, 36, 48);
  // Joystick box: 120 x 120 pixels
  rect(650, 300, 120, 120, 6);
  // Dot color
  fill(255, 170, 60);
  // Dot position follows the raw readings: 0 to 1023 scaled to the box
  circle(650 + (joyX / 1023) * 120, 300 + (joyY / 1023) * 120, 12);
  // Light text
  fill(230);
  // Raw X reading and its voltage: reading x 5 V / 1023
  text(`X ${joyX}  ${(joyX * 5 / 1023).toFixed(2)} V`, 780, 330);
  // Raw Y reading and its voltage
  text(`Y ${joyY}  ${(joyY * 5 / 1023).toFixed(2)} V`, 780, 350);
  // Button presses counted by the Arduino
  text(`Presses ${presses}`, 780, 370);
  // Brush size
  text(`Brush ${brushSize} px`, 780, 390);
  // Muted text for help
  fill(150, 160, 178);
  // Help lines
  text('Joystick: move brush', 650, 450);
  // Second help line
  text('Press stick / space: pen up/down', 650, 468);
  // Third help line
  text('Wheel or [ ]: brush size', 650, 486);
  // Fourth help line
  text('C: clear (LED flashes white)', 650, 504);
  // Fifth help line
  text('F: flip joystick up/down', 650, 522);
  // Status line across the top
  fill(230);
  // Status text size
  textSize(13);
  // Show the connection status
  text(status, 20, 30);
}

// Sends the LED color to the Arduino as text, e.g. "30,120,255" and a newline
function sendColor() {
  // Only send once the Arduino is running and at most every 50 ms
  if (!ready || millis() - lastSendMs < SEND_GAP_MS) return;
  // Build the line from the LED color
  const line = ledColor().join(',') + '\n';
  // Skip it if it is the same as the last line sent
  if (line === lastSent) return;
  // Send the text to the Arduino
  port.write(line);
  // Remember what was sent
  lastSent = line;
  // Remember when it was sent
  lastSendMs = millis();
}

// Opens the port if it is closed, or closes it if it is open
function toggleConnection() {
  // Closed: ask the user to pick the Arduino and open it at 9600 baud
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
    // Send the color again once ready
    lastSent = '';
    // Button text
    connectBtn.html('Connect Arduino');
    // Status text
    if ('serial' in navigator) status = 'Not connected. Click "Connect Arduino". Arrow keys + space work without it.';
    // Nothing to read
    return;
  }
  // Connected: button closes the port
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

// Handles one line from the Arduino: "x,y,presses"
function handleLine(line) {
  // Split at the commas and turn each piece into a number
  const parts = line.trim().split(',').map(Number);
  // Ignore broken lines, such as a half line right after the Arduino restarts
  if (parts.length !== 3 || parts.some(isNaN)) return;
  // Store the X reading
  joyX = parts[0];
  // Store the Y reading
  joyY = parts[1];
  // Store the press count
  presses = parts[2];
  // A change in the count means the stick was pressed: lift or lower the pen
  if (lastPresses !== null && presses !== lastPresses) togglePen();
  // Remember the count for next time
  lastPresses = presses;
  // The Arduino is running, so colors can be sent
  ready = true;
  // Tell the user
  status = 'Live: joystick -> page, color -> LED.';
}

// Lifts or lowers the pen
function togglePen() {
  // Flip the pen state
  penDown = !penDown;
  // Start the new line where the brush is now, so no line jumps from an old position
  prevX = brushX;
  // Same for the height position
  prevY = brushY;
}

// Runs when a key is pressed
function keyPressed() {
  // Keys 1 to 6 pick a color
  if (key >= '1' && key <= '6') colorIndex = Number(key) - 1;
  // Space lifts or lowers the pen, like pressing the stick
  if (key === ' ') togglePen();
  // C clears the paper and flashes the LED white
  if (key === 'c' || key === 'C') { clearPaper(); flashUntil = millis() + FLASH_MS; }
  // [ makes the brush smaller
  if (key === '[') brushSize = Math.max(MIN_SIZE, brushSize - 2);
  // ] makes the brush bigger
  if (key === ']') brushSize = Math.min(MAX_SIZE, brushSize + 2);
  // F turns the joystick's up/down direction the other way
  if (key === 'f' || key === 'F') ySign = -ySign;
  // Stop space and the arrow keys from scrolling the page
  return !(key === ' ' || [UP_ARROW, DOWN_ARROW, LEFT_ARROW, RIGHT_ARROW].includes(keyCode));
}

// Runs when the mouse is clicked
function mousePressed() {
  // Which swatch was clicked, if any
  const i = swatchAt(mouseX, mouseY);
  // Pick that color
  if (i >= 0) colorIndex = i;
  // A click on the paper moves the brush there
  if (mouseX > PAPER_X && mouseX < PAPER_X + PAPER_W && mouseY > PAPER_Y && mouseY < PAPER_Y + PAPER_H) {
    // New brush position, with the pen lifted so no line is drawn to it
    brushX = mouseX - PAPER_X;
    // New height position
    brushY = mouseY - PAPER_Y;
    // Start the next line from here
    prevX = brushX;
    // Same for the height position
    prevY = brushY;
  }
}

// Runs when the mouse wheel turns over the page
function mouseWheel(event) {
  // Ignore the wheel outside the canvas
  if (mouseX < 0 || mouseX > width || mouseY < 0 || mouseY > height) return true;
  // Wheel down makes the brush smaller, up makes it bigger, by 2 pixels per notch
  brushSize = constrain(brushSize + (event.delta > 0 ? -2 : 2), MIN_SIZE, MAX_SIZE);
  // Stop the page from scrolling
  return false;
}
