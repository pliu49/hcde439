// HCDE 439 final project: GlowPad, a universal controller.
// One firmware for every GlowPad app: the Arduino only senses, reports and obeys; the computer decides what everything means.
// Play mode: Glow Ninja (p5.js in Chrome). Control mode: joystick_mouse.py moves the real cursor.
// Inputs: joystick X (A0), joystick Y (A1), joystick button (D2) and a 10 kOhm potentiometer (A2).
// Outputs: a common-cathode RGB LED (D9 red, D10 green, D5 blue) and a passive buzzer (D8).
// The Arduino sends the four inputs to the p5.js page; the page sends back LED colors and buzzer notes.

// Analog pin wired to the joystick's VRx pin (left/right)
const int JOY_X_PIN = A0;
// Analog pin wired to the joystick's VRy pin (up/down)
const int JOY_Y_PIN = A1;
// Digital pin wired to the joystick's SW pin (pressing the stick down)
const int JOY_SW_PIN = 2;
// Analog pin wired to the potentiometer's middle (wiper) pin, which sets the difficulty
const int POT_PIN = A2;
// PWM pin wired through a 220 ohm resistor to the LED's red leg
const int RED_PIN = 9;
// PWM pin wired through a 220 ohm resistor to the LED's green leg
const int GREEN_PIN = 10;
// PWM pin wired through a 220 ohm resistor to the LED's blue leg (moved from D11: tone() takes over D11's timer)
const int BLUE_PIN = 5;
// Pin wired through a 220 ohm resistor to the passive buzzer
const int BUZZER_PIN = 8;
// Send the inputs to the page every 20 ms, which is 50 times per second
const unsigned long REPORT_MS = 20;
// Ignore the button for 200 ms after a press so contact bounce counts as one press
const unsigned long DEBOUNCE_MS = 200;

// Time the last report was sent
unsigned long lastReportMs = 0;
// Number of button presses so far; it wraps from 255 to 0, and the page only looks for a change
byte pressCount = 0;
// Whether the button was down at the last check, to find the moment it is pressed
bool wasDown = false;
// Time of the last counted press, for the debounce
unsigned long lastPressMs = 0;
// Letter of the command being received: 'C' for an LED color, 'T' for a buzzer tone, 0 for none
char command = 0;
// Numbers of the command being received (up to three)
long numbers[3] = {0, 0, 0};
// Which number of the command is being received now
int field = 0;
// The number being built up digit by digit
long value = 0;

// setup() runs once when the Arduino powers up or resets (opening the port from the page also resets it)
void setup() {
  // Start serial at 115200 bits per second, the same speed the page uses
  Serial.begin(115200);
  // Turn on the built-in pull-up resistor: the pin reads HIGH until the pressed button connects it to GND
  pinMode(JOY_SW_PIN, INPUT_PULLUP);
  // Make the red pin an output so it can drive the LED
  pinMode(RED_PIN, OUTPUT);
  // Make the green pin an output
  pinMode(GREEN_PIN, OUTPUT);
  // Make the blue pin an output
  pinMode(BLUE_PIN, OUTPUT);
  // Make the buzzer pin an output so tone() can drive it
  pinMode(BUZZER_PIN, OUTPUT);
}

// loop() runs over and over forever
void loop() {
  // Read any commands the page has sent and act on them
  readCommands();
  // Count a new joystick button press
  checkButton();
  // Send the inputs to the page every 20 ms
  report();
}

// Reads lines like "C 255,120,0" (LED color) or "T 523,80" (tone in Hz for 80 ms) one character at a time
void readCommands() {
  // Handle every character that has arrived
  while (Serial.available() > 0) {
    // Take the next character
    char c = Serial.read();
    // A letter starts a new command
    if (c == 'C' || c == 'T') {
      // Remember which command it is
      command = c;
      // Start at the first number
      field = 0;
      // Start that number at 0
      value = 0;
    // A digit adds to the current number
    } else if (c >= '0' && c <= '9') {
      // Shift the number one place left and add the new digit, e.g. 52 then '3' gives 523
      value = value * 10 + (c - '0');
      // Cap the number so a garbled line cannot overflow it
      if (value > 100000) value = 100000;
    // A comma ends a number
    } else if (c == ',') {
      // Store the number if there is room for it
      if (field < 3) numbers[field] = value;
      // Move to the next number
      field++;
      // Start the next number at 0
      value = 0;
    // A newline ends the command
    } else if (c == '\n') {
      // Store the last number if there is room for it
      if (field < 3) numbers[field] = value;
      // Carry out the command with the count of numbers it had
      runCommand(field + 1);
      // Wait for the next command letter
      command = 0;
      // Start at the first number again
      field = 0;
      // Start that number at 0
      value = 0;
    }
  }
}

// Carries out a complete command; count is how many numbers it had
void runCommand(int count) {
  // "C r,g,b": set the LED color
  if (command == 'C' && count == 3) {
    // Red brightness, 0 (off) to 255 (fully on)
    analogWrite(RED_PIN, constrain(numbers[0], 0, 255));
    // Green brightness
    analogWrite(GREEN_PIN, constrain(numbers[1], 0, 255));
    // Blue brightness
    analogWrite(BLUE_PIN, constrain(numbers[2], 0, 255));
  }
  // "T hz,ms": play a note on the buzzer
  if (command == 'T' && count == 2) {
    // Play the pitch for the given time; tone() keeps running in the background, so the loop does not wait
    tone(BUZZER_PIN, constrain(numbers[0], 31, 5000), constrain(numbers[1], 1, 2000));
  }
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

// Sends one line "x,y,presses,knob", e.g. "512,498,3,700", to the page
void report() {
  // Wait until 20 ms have passed since the last line
  if (millis() - lastReportMs < REPORT_MS) return;
  // Remember when this line is sent
  lastReportMs = millis();
  // X position: 0 to 1023, about 512 when the stick is let go
  Serial.print(analogRead(JOY_X_PIN));
  // Comma between numbers
  Serial.print(',');
  // Y position, same range
  Serial.print(analogRead(JOY_Y_PIN));
  // Comma between numbers
  Serial.print(',');
  // Button press count
  Serial.print(pressCount);
  // Comma between numbers
  Serial.print(',');
  // Knob position: 0 to 1023, then end the line
  Serial.println(analogRead(POT_PIN));
}
