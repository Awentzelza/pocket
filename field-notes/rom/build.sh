set -e
cd /home/claude/fnrom
CF="-mcpu=arm7tdmi -mthumb -mthumb-interwork -O2 -ffreestanding -fno-builtin -Wall -Wno-unused-function -Wno-misleading-indentation -Wno-char-subscripts"
mkdir -p obj
arm-none-eabi-as -mcpu=arm7tdmi src/crt0.s -o obj/crt0.o
for f in core world game assets wgfx; do arm-none-eabi-gcc $CF -c src/$f.c -o obj/$f.o; done
arm-none-eabi-gcc -mcpu=arm7tdmi -mthumb-interwork -nostdlib -T gba.ld obj/crt0.o obj/core.o obj/world.o obj/game.o obj/assets.o obj/wgfx.o -lgcc -o obj/fn.elf
arm-none-eabi-objcopy -O binary obj/fn.elf FieldNotes.gba
python3 gbafix.py FieldNotes.gba FIELDNOTES CFNE
