# Rebuild ../index.html from sources (run from src/)
python3 -c "
s=open('ui.html').read(); c=open('gb.js').read().replace('</script','<\\\\/script'); g=open('gbacore.js').read().replace('</script','<\\\\/script')
s=s.replace('<script>\n/*GBCORE*/\n</script>','<script>\n/*GBCORE*/\n</script>\n<script>\n/*GBACORE*/\n</script>')
open('../index.html','w').write(s.replace('/*GBCORE*/',c).replace('/*GBACORE*/',g))"
