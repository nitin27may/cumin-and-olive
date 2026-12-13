/**
 * What is wrong with the sign-in form before it is sent. The form turns the browser's own bubbles off and shows these
 * under each field instead; the server checks everything again.
 */
export interface AuthFieldErrors {
  email?: string;
  otp?: string;
  password?: string;
}

/** Only the fields on screen are passed. `newPassword` applies the length rule, which signing in must not. */
export function authFieldErrors(input: { email: string; otp?: string; password?: string; newPassword?: boolean }): AuthFieldErrors {
  const errors: AuthFieldErrors = {};
  const email = input.email.trim();
  if (email === "") errors.email = "Enter your email address.";
  else if (!/^[^\s@]+@[^\s@]+$/.test(email)) errors.email = "Enter an email address like name@example.com.";
  if (input.otp !== undefined && !/^\d{6}$/.test(input.otp)) errors.otp = "Enter the six digits from the email.";
  if (input.password !== undefined) {
    if (input.newPassword && (input.password.length < 12 || input.password.length > 128)) errors.password = "Use 12 to 128 characters.";
    else if (input.password === "") errors.password = "Enter your password.";
  }
  return errors;
}
