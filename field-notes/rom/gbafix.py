import sys
p=sys.argv[1]; title=(sys.argv[2] if len(sys.argv)>2 else 'FIELDNOTES')[:12]; code=(sys.argv[3] if len(sys.argv)>3 else 'CFNE')[:4]
d=bytearray(open(p,'rb').read())
logo=open('/home/claude/romcheck/emerald.gba','rb').read()[4:0xA0]   # standard boot logo bytes every cart carries
d[4:0xA0]=logo
d[0xA0:0xAC]=title.encode().ljust(12,b'\0'); d[0xAC:0xB0]=code.encode(); d[0xB0:0xB2]=b'01'; d[0xB2]=0x96
d[0xBD]=(-sum(d[0xA0:0xBD])-0x19)&0xFF
while len(d)%4: d.append(0)
open(p,'wb').write(d); print('fixed', p, len(d), 'bytes, checksum', hex(d[0xBD]))
