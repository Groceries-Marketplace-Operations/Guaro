'use strict';
// Pipe stdout into "docker exec -i <tequila-backend> node -" to run on the allowlisted host.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs'),
  path = require('node:path');
const root = path.join(__dirname, '..');
const archive = path.join(root, 'promo-manager/vendor/xlsx-0.20.3.tgz');
const installed = process.env.SFTP_DICTIONARY_XLSX_BUNDLE;
const library = installed
  ? fs.readFileSync(installed, 'utf8')
  : execFileSync('tar', ['-xOf', archive, 'package/dist/xlsx.full.min.js'], {
      encoding: 'utf8',
      maxBuffer: 4 * 1024 * 1024,
    });
const scanner = fs.readFileSync(path.join(__dirname, 'map-sftp-dictionary.cjs'), 'utf8');
process.stdout.write(
  'const dictionaryWorkbook=(()=>{const module={exports:{}};const exports=module.exports;\n' +
    library +
    '\n;return module.exports;})();\n' +
    scanner,
);
