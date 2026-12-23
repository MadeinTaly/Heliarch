// Tells the core not to confirm a new image by itself: the main loop does it once Wi-Fi has been up for 60 s.
// In its own file because the Arduino prototype generator trips over extern "C" in a sketch.
extern "C" bool verifyRollbackLater() { return true; }
