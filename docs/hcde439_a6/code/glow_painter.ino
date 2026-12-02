// HCDE 439 Web Serial assignment: Glow Painter.
// Inputs: a joystick module (X axis, Y axis and its push button). Output: a common-cathode RGB LED.
// The Arduino sends the joystick to the p5.js page, and the page sends back the paint color for the LED.

// Analog pin wired to the joystick's VRx pin (left/right)
const int JOY_X_PIN = A0;
// Analog pin wired to the joystick's VRy pin (up/down)
const int JOY_Y_PIN = A1;
// Digital pin wired to the joystick's SW pin (pressing the stick down)
const int JOY_SW_PIN = 2;
// PWM pin wired through a 220 ohm resistor to the LED's red leg
const int RED_PIN = 9;
// PWM pin wired through a 220 ohm resistor to the LED's green leg
const int GREEN_PIN = 10;
// PWM pin wired through a 220 ohm resistor to the LED's blue leg
const int BLUE_PIN = 11;
// Send the joystick to the page every 20 ms, which is 50 times per second
const unsigned long REPORT_MS = 20;
// Ignore the button for 200 ms after a press so contact bounce counts as one press
const unsigned long DEBOUNCE_MS = 200;

// Time the last joystick report was sent
unsigned long lastReportMs = 0;
// Number of button presses so far; it wraps from 255 to 0, and the page only looks for a change
byte pressCount = 0;
// Whether the button was down at the last check, to find the moment it is pressed
bool wasDown = false;
// Time of the last counted press, for the debounce
unsigned long lastPressMs = 0;
// Red, green and blue values (0 to 255) of the line being received from the page
int color[3] = {0, 0, 0};
// Which of the three numbers in the line is being received now: 0 red, 1 green, 2 blue
int field = 0;
// The number being built up digit by digit
int value = 0;

// setup() runs once when the Arduino powers up or resets (opening the port from the page also resets it)
void setup() {
  // Start serial at 9600 bits per second, the same speed the page uses
  Serial.begin(9600);
  // Turn on the built-in pull-up resistor: the pin reads HIGH until the pressed button connects it to GND
  pinMode(JOY_SW_PIN, INPUT_PULLUP);
  // Make the red pin an output so it can drive the LED
  pinMode(RED_PIN, OUTPUT);
  // Make the green pin an output
  pinMode(GREEN_PIN, OUTPUT);
  // Make the blue pin an output
  pinMode(BLUE_PIN, OUTPUT);
}

// loop() runs over and over forever
void loop() {
  // Read any color line the page has sent and update the LED
  readColor();
  // Count a new joystick button press
  checkButton();
  // Send the joystick to the page every 20 ms
  report();
}

// Reads text like "255,120,0" followed by a newline, one character at a time, so the loop never waits
void readColor() {
  // Handle every character that has arrived
  while (Serial.available() > 0) {
    // Take the next character
    char c = Serial.read();
    // A digit adds to the current number
    if (c >= '0' && c <= '9') {
      // Shift the number one place left and add the new digit, e.g. 12 then '5' gives 125
      value = value * 10 + (c - '0');
    // A comma ends the red or green number
    } else if (c == ',') {
      // Store the number if there is room for it
      if (field < 3) color[field] = constrain(value, 0, 255);
      // Move to the next number
      field++;
      // Start the next number at 0
      value = 0;
    // A newline ends the line
    } else if (c == '\n') {
      // Only use the line if it had exactly three numbers (two commas before the newline)
      if (field == 2) {
        // Store the blue number
        color[2] = constrain(value, 0, 255);
        // Show the color on the LED
        showColor();
      }
      // Get ready for the next line
      field = 0;
      // Start the next number at 0
      value = 0;
    }
  }
}

// Sends the stored color to the LED with PWM: 0 is off, 255 is fully on
void showColor() {
  // Red brightness
  analogWrite(RED_PIN, color[0]);
  // Green brightness
  analogWrite(GREEN_PIN, color[1]);
  // Blue brightness
  analogWrite(BLUE_PIN, color[2]);
}

// Counts one press each time the button goes from up to down
void checkButton() {
  // The pin reads LOW while the stick is pressed, because the button connects it to GND
  bool down = digitalRead(JOY_SW_PIN) == LOW;
  // Count only the moment of pressing, and only if 200 ms have passed since the last press
  if (down && !wasDown && millis() - lastPressMs > DEBOUNCE_MS) {
    // Add one press
    pressCount++;
    // Remember when it happened
    lastPressMs = millis();
  }
  // Remember the state for the next check
  wasDown = down;
}

// Sends one line "x,y,presses", e.g. "512,498,3", to the page
void report() {
  // Wait until 20 ms have passed since the last line
  if (millis() - lastReportMs < REPORT_MS) return;
  // Remember when this line is sent
  lastReportMs = millis();
  // X position: 0 (one side) to 1023 (other side), about 512 when the stick is let go
  Serial.print(analogRead(JOY_X_PIN));
  // Comma between numbers
  Serial.print(',');
  // Y position, same range
  Serial.print(analogRead(JOY_Y_PIN));
  // Comma between numbers
  Serial.print(',');
  // Press count, then end the line
  Serial.println(pressCount);
}
