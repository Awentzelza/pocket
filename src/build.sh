# Rebuild ../index.html from sources (run from src/)
# The version shown in the menu is the build date plus a hash of the sources, so a
# screenshot of the menu says exactly which build a phone is running.
python3 -c "
import hashlib, datetime
s=open('ui.html').read(); c=open('gb.js').read().replace('</script','<\\\\/script'); g=open('gbacore.js').read().replace('</script','<\\\\/script')
ver=datetime.date.today().isoformat()+' · '+hashlib.sha256((s+c+g).encode()).hexdigest()[:6]
s=s.replace('<script>\n/*GBCORE*/\n</script>','<script>\n/*GBCORE*/\n</script>\n<script>\n/*GBACORE*/\n</script>').replace('__BUILD__',ver)
open('../index.html','w').write(s.replace('/*GBCORE*/',c).replace('/*GBACORE*/',g))"
