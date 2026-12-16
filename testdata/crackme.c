#include <stdio.h>
static int checksum(const char *s) {
    int h = 5381;
    while (*s) { h = ((h << 5) + h) ^ (unsigned char)*s++; }
    return h;
}
int verify(const char *s) { return checksum(s) == 0x1a2b3c4d; }
int main(int argc, char **argv) {
    if (argc > 1 && verify(argv[1])) puts("OK");
    else puts("Nope");
    return 0;
}
