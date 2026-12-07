// Small input checks shared by the sign-up, profile and password routes.
const normalizePhone = (p) => String(p ?? '').replace(/[\s().-]/g, '');
const cleanText = (t) => String(t ?? '').trim().replace(/\s+/g, ' ');

function phoneProblem(phone) {
  return /^\+?[0-9]{9,15}$/.test(phone) ? null : 'Please enter a phone number with 9 to 15 digits (for example 0812345678).';
}
function addressProblem(address) {
  return address.length < 10 || address.length > 300 ? 'Please enter your full address (10 to 300 characters).' : null;
}
function passwordProblem(pw) {
  if (pw.length < 8) return 'Password must be at least 8 characters.';
  if (pw.length > 72) return 'Password must be at most 72 characters.';
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return 'Password must contain at least one letter and one number.';
  return null;
}
module.exports = { normalizePhone, cleanText, phoneProblem, addressProblem, passwordProblem };
