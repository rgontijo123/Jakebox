/** Failure reasons stored on a generation / voice persona when the problem is
 * the user's cloned voice, so the UI can explain it instead of showing a
 * generic provider error. Plain strings: shared by server and client code. */
export const VOICE_EXPIRED = "Voice recording expired";
export const VOICE_FAILED = "Generation with your voice failed";
// Same idea for the reference song and for lyrics the service refuses.
export const REFERENCE_COPYRIGHT = "Reference song refused: copyrighted";
export const REFERENCE_FAILED = "Reference song could not be used";
export const LYRICS_COPYRIGHT = "Lyrics refused: copyrighted";
