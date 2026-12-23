const path = require('path');
const ROOT = __dirname;
module.exports = {
  darkMode: 'class',
  content: [path.join(ROOT, 'src/views/**/*.ejs'), path.join(ROOT, 'public/js/**/*.js')],
  theme: { extend: { colors: { ocean: { 900: '#102824', 800: '#193730', 700: '#23453c', 600: '#38574b' } } } }
};
