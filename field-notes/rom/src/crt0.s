    .section .crt0,"ax"
    .global _start
    .arm
_start:
    b       rom_start
    .fill   156,1,0
    .fill   12,1,0
    .fill   4,1,0
    .byte   0x30,0x31,0x96,0x00,0x00
    .fill   7,1,0
    .byte   0x00,0x00,0,0
rom_start:
    mov     r0, #0x12
    msr     cpsr_c, r0
    ldr     sp, =0x03007FA0
    mov     r0, #0x1F
    msr     cpsr_c, r0
    ldr     sp, =0x03007F00
    ldr     r0, =__data_lma
    ldr     r1, =__data_start
    ldr     r2, =__data_end
1:  cmp     r1, r2
    ldrlt   r3, [r0], #4
    strlt   r3, [r1], #4
    blt     1b
    ldr     r0, =__iwram_lma
    ldr     r1, =__iwram_start
    ldr     r2, =__iwram_end
2:  cmp     r1, r2
    ldrlt   r3, [r0], #4
    strlt   r3, [r1], #4
    blt     2b
    ldr     r1, =__bss_start
    ldr     r2, =__bss_end
    mov     r3, #0
3:  cmp     r1, r2
    strlt   r3, [r1], #4
    blt     3b
    ldr     r0, =main
    mov     lr, pc
    bx      r0
4:  b       4b

    .global irq_handler
irq_handler:
    mov     r3, #0x04000000
    ldr     r2, [r3, #0x200]
    and     r1, r2, r2, lsr #16
    add     r3, r3, #0x200
    strh    r1, [r3, #2]
    ldr     r2, =0x03007FF8
    ldrh    r0, [r2]
    orr     r0, r0, r1
    strh    r0, [r2]
    ldr     r2, =0x03007FF0
    ldr     r0, [r2]
    add     r0, r0, #1
    str     r0, [r2]
    bx      lr
    .pool
