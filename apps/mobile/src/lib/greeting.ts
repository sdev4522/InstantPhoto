export function greeting(lang: 'hi' | 'en', h = new Date().getHours()) {
  if (lang === 'hi') return h < 12 ? 'सुप्रभात' : h < 17 ? 'नमस्ते' : 'शुभ संध्या';
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}
