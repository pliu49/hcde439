# Joystick Mouse (GlowPad Control mode): turns the GlowPad Arduino into a mouse for the whole computer.
# The Arduino (running glowpad.ino) sends "x,y,presses,knob" 50 times a second.
# This script moves the real cursor from the joystick, clicks when the stick is pressed, sets the speed with the knob,
# and sends LED colors and buzzer beeps back so every click is felt on the controller.
# Run:  python3 joystick_mouse.py          (finds the Arduino by itself)
#       python3 joystick_mouse.py --port COM5   or   --port /dev/cu.usbmodem1101
# Stop: Ctrl+C in this window, or throw the cursor into a screen corner (pyautogui's safety stop).

# Reads the command-line options
import argparse
# Lets the script pause for the Arduino to restart
import time
# Talks to the Arduino over USB serial (install with: pip install pyserial)
import serial
# Lists the serial ports, to find the Arduino
from serial.tools import list_ports
# Moves and clicks the real mouse (install with: pip install pyautogui)
import pyautogui

# Serial speed; must match Serial.begin(115200) in the firmware
BAUD_RATE = 115200
# Pushes smaller than 12 percent of the stick's travel count as zero, so a resting stick does not drift the cursor
DEAD_ZONE = 0.12
# Cursor speed with the knob all the way down, in pixels per reading (50 readings per second: 100 px/s)
SLOW_SPEED = 2
# Cursor speed with the knob all the way up, in pixels per reading (50 readings per second: 1500 px/s)
FAST_SPEED = 30
# Speed curve: above 1, small pushes move very slowly for precise aiming and big pushes move fast
CURVE = 1.8
# How many readings to average at start to find where the stick rests
CALIBRATE_READINGS = 25

# Do not wait between pyautogui actions, so the cursor moves smoothly
pyautogui.PAUSE = 0
# Keep pyautogui's safety stop: slamming the cursor into a screen corner ends the script
pyautogui.FAILSAFE = True


# Finds the Arduino's serial port by its name, or returns None
def find_port():
    # Words that Arduino and Arduino-clone USB chips use in their port names and descriptions
    hints = ("arduino", "usbmodem", "usbserial", "ch340", "wchusb", "ttyacm", "ttyusb")
    # Look at every serial port on the computer
    for p in list_ports.comports():
        # Join the port's name, description and maker into one lowercase string
        text = f"{p.device} {p.description} {p.manufacturer}".lower()
        # The first one with a hint is the Arduino
        if any(h in text for h in hints):
            # Hand back its name, e.g. COM5 or /dev/cu.usbmodem1101
            return p.device
    # Nothing found
    return None


# Reads one "x,y,presses,knob" line and returns the four numbers, or None for a broken line
def read_values(link):
    # Read up to the end of the line and turn the bytes into text
    line = link.readline().decode("ascii", errors="ignore").strip()
    # Split at the commas
    parts = line.split(",")
    # A good line has exactly four whole numbers
    if len(parts) != 4 or not all(p.isdigit() for p in parts):
        # Ignore it, such as the half line right after the Arduino restarts
        return None
    # Turn the four pieces into numbers
    return [int(p) for p in parts]


# Turns one joystick reading into a push from -1 to 1, measured from where the stick rests
def push(raw, center):
    # Room on the side the stick is pushed toward (the rest point is not always exactly 512), never zero
    room = max(1.0, (1023 - center) if raw >= center else center)
    # How far the stick is pushed, as a fraction of that room
    p = max(-1.0, min(1.0, (raw - center) / room))
    # Small pushes count as zero
    if abs(p) < DEAD_ZONE:
        # No movement
        return 0.0
    # Rescale so movement starts gently right at the edge of the dead zone
    p = (abs(p) - DEAD_ZONE) / (1 - DEAD_ZONE) * (1 if p > 0 else -1)
    # Apply the curve but keep the direction
    return (abs(p) ** CURVE) * (1 if p > 0 else -1)


# Sends one command line to the Arduino: "C r,g,b" for the LED or "T hz,ms" for the buzzer
def send(link, text):
    # Add the newline the firmware waits for and send the bytes
    link.write((text + "\n").encode("ascii"))


# Connects, calibrates, then moves and clicks the mouse until stopped
def main():
    # Describe the options for --help
    parser = argparse.ArgumentParser(description="Use the Arduino joystick as a mouse.")
    # Which serial port to use, if finding it automatically fails
    parser.add_argument("--port", help="serial port, e.g. COM5 or /dev/cu.usbmodem1101")
    # Turn up/down the other way
    parser.add_argument("--flip-y", action="store_true", help="swap up and down")
    # Turn left/right the other way
    parser.add_argument("--flip-x", action="store_true", help="swap left and right")
    # No beeps
    parser.add_argument("--quiet", action="store_true", help="no buzzer beeps")
    # Read what was typed on the command line
    args = parser.parse_args()
    # Use the given port, or look for the Arduino
    port = args.port or find_port()
    # Stop with a clear message if there is none
    if not port:
        # Say what to do
        raise SystemExit("No Arduino found. Plug it in, close the Arduino Serial Monitor, or pass --port.")
    # Open the port; time out reads after 1 s so the script never hangs
    link = serial.Serial(port, BAUD_RATE, timeout=1)
    # Say which port is used
    print(f"Connected to {port}. Waiting for the Arduino to restart...")
    # Opening the port restarts the Arduino; give it 2 seconds
    time.sleep(2)
    # Throw away anything sent during the restart
    link.reset_input_buffer()
    # Tell the user to let go of the stick
    print("Calibrating: do not touch the joystick...")
    # Stick readings collected while it rests
    rest = []
    # Collect the readings
    while len(rest) < CALIBRATE_READINGS:
        # One line
        values = read_values(link)
        # Keep the good ones
        if values:
            # Store x and y
            rest.append(values[:2])
    # Average x reading at rest
    cx = sum(v[0] for v in rest) / len(rest)
    # Average y reading at rest
    cy = sum(v[1] for v in rest) / len(rest)
    # A stick at rest should read near the middle (about 512); far from it means a wiring problem
    if not (200 < cx < 823 and 200 < cy < 823):
        # Turn the LED off before stopping
        send(link, "C 0,0,0")
        # What the numbers mean
        hint = "Near 1023: the joystick's GND is not connected. Near 0: its +5V is not connected."
        # What to check
        check = "Check +5V -> Uno 5V (or + rail), GND -> Uno GND (or - rail), VRx -> A0, VRy -> A1, then run again."
        # Explain and stop
        raise SystemExit(f"Joystick reads x={cx:.0f}, y={cy:.0f} at rest; it should be about 512, 512.\n{hint}\n{check}")
    # Show the rest point
    print(f"Rest point x={cx:.0f}, y={cy:.0f}. Ready: push to move, press the stick to click, knob = speed. Ctrl+C to stop.")
    # Press count from the last reading, or None before the first
    last_presses = None
    # Last LED color sent, so the same color is not sent 50 times a second
    last_led = None
    # Time a click flash ends
    flash_until = 0.0
    # Leftover fractions of a pixel, so slow movement is not lost to rounding
    carry_x = 0.0
    # Same for up/down
    carry_y = 0.0
    # Show a "ready" beep
    if not args.quiet:
        # Short high note
        send(link, "T 1047,60")
    # Run until Ctrl+C or the safety corner
    try:
        # Keep going forever
        while True:
            # One reading
            values = read_values(link)
            # Skip broken lines
            if not values:
                # Next line
                continue
            # Unpack the four numbers
            x, y, presses, knob = values
            # Knob 0 to 1023 becomes a speed between slow and fast
            speed = SLOW_SPEED + (knob / 1023) * (FAST_SPEED - SLOW_SPEED)
            # Sideways move this reading, flipped if asked, plus last time's leftover
            dx = push(x, cx) * speed * (-1 if args.flip_x else 1) + carry_x
            # Up/down move, flipped if asked, plus leftover
            dy = push(y, cy) * speed * (-1 if args.flip_y else 1) + carry_y
            # Whole pixels to move now
            mx, my = int(dx), int(dy)
            # Keep the fractions for next time
            carry_x, carry_y = dx - mx, dy - my
            # Move the real cursor if there is anything to move
            if mx or my:
                # Relative move from where the cursor is
                pyautogui.moveRel(mx, my, _pause=False)
            # A change in the press count means the stick was pressed
            if last_presses is not None and presses != last_presses:
                # Left click where the cursor is
                pyautogui.click(_pause=False)
                # White LED flash for 0.15 s
                flash_until = time.time() + 0.15
                # Short click beep
                if not args.quiet:
                    # 880 Hz for 40 ms
                    send(link, "T 880,40")
            # Remember the count
            last_presses = presses
            # LED: white during a click flash, otherwise blue (slow) to red (fast) to show the knob's speed
            led = "C 255,255,255" if time.time() < flash_until else f"C {round(160 * knob / 1023)},0,{round(160 * (1 - knob / 1023))}"
            # Send it only when it changes
            if led != last_led:
                # Send the color
                send(link, led)
                # Remember it
                last_led = led
    # Ctrl+C stops the loop
    except KeyboardInterrupt:
        # Say goodbye
        print("\nStopped.")
    # The safety corner stops the loop too
    except pyautogui.FailSafeException:
        # Explain why it stopped
        print("\nStopped: the cursor hit a screen corner (safety stop).")
    # Whatever happened, tidy up
    finally:
        # Turn the LED off
        send(link, "C 0,0,0")
        # Close the port so other programs can use it
        link.close()


# Run main() when the file is started directly
if __name__ == "__main__":
    # Start
    main()
