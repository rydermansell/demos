// Builds the practice page with the exact rules from Assistant.gs. Run: node backend/practice/build.js > page.html, then republish it.
const fs=require('fs'),p=require('path'),g=fs.readFileSync(p.join(__dirname,'../Assistant.gs'),'utf8');
const core=g.split('/* AI_CORE_START */')[1].split('/* AI_CORE_END */')[0], cols=/const ASSISTANT_COLS = (\[.*?\]);/.exec(g)[1];
process.stdout.write(fs.readFileSync(p.join(__dirname,'page.src.html'),'utf8').replace('/*CORE*/',()=>core).replace('/*COLS*/',()=>cols));
