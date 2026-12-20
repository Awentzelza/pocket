# Rebuild ../index.html from these sources (run from field-notes/src)
python3 - <<'PY'
code='\n'.join(open(f).read() for f in ['data.js','art.js','world.js','game.js']).replace('</script','<\\/script')
open('../index.html','w').write(open('shell.html').read().replace('/*CODE*/',code))
PY
