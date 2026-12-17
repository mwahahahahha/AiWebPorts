/*
 * FridaLab target binary — the native reference program behind the
 * "fridalab-target" process in Frida Web's Browser Lab.
 *
 * The WebAssembly-free Browser Lab does not execute this ELF.  It maps the
 * compiled .text and .rodata sections of this program into its virtual address
 * space so that Frida's Module, Memory, Instruction and disassembler APIs see
 * real x86-64 code and real strings.  The live call loop uses the same
 * behaviour as the functions below.
 *
 * Build: scripts/build-lab-target.sh (gcc -O1 -fno-pie -no-pie)
 */
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#define LAB_EXPORT __attribute__((noinline, used, visibility("default")))

volatile int g_license_valid = 0;
volatile unsigned int g_counter = 0;

static const char *const lab_strings[] = {
    "FRD-2026-FRIDA-LAB!",
    "FRD-0000-0000-0000-0000",
    "s3cr3t-pass",
    "FLAG{fr1da_w3b_l4b}",
    "/etc/fridalab/license.key",
    "https://api.fridalab.example/v1/verify",
    "-----BEGIN CERTIFICATE-----",
    "fridalab-target 1.0.0",
    "admin",
    "com.fridalab.securevault",
};

LAB_EXPORT const char *lab_rodata_anchor(void) {
    return lab_strings[0];
}

static int lab_strlen(const char *s) {
    int n = 0;
    while (s[n] != '\0')
        n++;
    return n;
}

static int lab_streq(const char *a, const char *b) {
    int i = 0;
    while (a[i] != '\0' && b[i] != '\0') {
        if (a[i] != b[i])
            return 0;
        i++;
    }
    return a[i] == b[i];
}

static int is_upper_alnum(char c) {
    return (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9');
}

LAB_EXPORT int license_check(const char *serial) {
    if (serial == NULL)
        return 0;
    if (!lab_streq(serial, "FRD-2026-FRIDA-LAB!"))
        return 0;
    g_license_valid = 1;
    return 1;
}

static unsigned int checksum36(const char *serial, int end) {
    unsigned int h = 5381;
    int i;
    for (i = 0; i < end; i++) {
        char c = serial[i];
        if (c == '-')
            continue;
        h = ((h << 5) + h) + (unsigned char)c;
    }
    return h % 1679616u; /* 36^4 */
}

static void encode36(unsigned int v, char out[4]) {
    static const char alphabet[] = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    int i;
    for (i = 3; i >= 0; i--) {
        out[i] = alphabet[v % 36u];
        v /= 36u;
    }
}

LAB_EXPORT int verify_serial(const char *serial) {
    int i;
    char expect[4];
    if (serial == NULL || lab_strlen(serial) != 23)
        return 0;
    if (serial[0] != 'F' || serial[1] != 'R' || serial[2] != 'D' || serial[3] != '-')
        return 0;
    if (serial[8] != '-' || serial[13] != '-' || serial[18] != '-')
        return 0;
    for (i = 4; i < 19; i++) {
        if (i == 8 || i == 13)
            continue;
        if (!is_upper_alnum(serial[i]))
            return 0;
    }
    encode36(checksum36(serial, 18), expect);
    for (i = 0; i < 4; i++) {
        if (serial[19 + i] != expect[i])
            return 0;
    }
    return 1;
}

LAB_EXPORT int check_password(const char *input) {
    if (input == NULL)
        return 0;
    return lab_streq(input, "s3cr3t-pass");
}

LAB_EXPORT void derive_key(const char *password, unsigned char *out, int len) {
    unsigned int h = 2166136261u;
    int i;
    if (password == NULL || out == NULL || len <= 0)
        return;
    for (i = 0; password[i] != '\0'; i++) {
        h ^= (unsigned char)password[i];
        h *= 16777619u;
    }
    for (i = 0; i < len; i++) {
        h ^= h << 13;
        h ^= h >> 17;
        h ^= h << 5;
        out[i] = (unsigned char)(h & 0xffu);
    }
}

LAB_EXPORT void generate_token(unsigned char *out, int len) {
    unsigned int s = 0x46524944u ^ (g_counter++ * 2654435761u);
    int i;
    if (out == NULL || len <= 0)
        return;
    for (i = 0; i < len; i++) {
        s ^= s << 13;
        s ^= s >> 17;
        s ^= s << 5;
        out[i] = (unsigned char)(s & 0xffu);
    }
}

/*
 * A small keyed mixing routine used by the lab in place of a library cipher.
 * It is intentionally simple and is not meant for real cryptography.
 */
LAB_EXPORT void aes_encrypt(const unsigned char *in, unsigned char *out,
                            int len, const unsigned char *key) {
    unsigned int state = 0x9e3779b9u;
    int i;
    if (in == NULL || out == NULL || key == NULL || len <= 0)
        return;
    for (i = 0; i < 16; i++)
        state = (state * 33u) ^ key[i];
    for (i = 0; i < len; i++) {
        unsigned char k;
        state = state * 1103515245u + 12345u;
        k = (unsigned char)((state >> 16) ^ (state >> 24));
        out[i] = (unsigned char)((in[i] ^ k) + (unsigned char)i);
    }
}

LAB_EXPORT int decrypt_secret(const char *password, char *out, int out_len) {
    static const char secret[] = "FLAG{fr1da_w3b_l4b}";
    int n;
    if (!check_password(password) || out == NULL || out_len <= 0)
        return 0;
    n = lab_strlen(secret);
    if (n + 1 > out_len)
        n = out_len - 1;
    for (int i = 0; i < n; i++)
        out[i] = secret[i];
    out[n] = '\0';
    return n;
}

LAB_EXPORT int ssl_verify_cert(int preverify_ok, void *store_ctx) {
    (void)store_ctx;
    if (preverify_ok == 1)
        return 1;
    return 0;
}

LAB_EXPORT unsigned int compute_checksum(const unsigned char *data, int len) {
    unsigned int h = 5381;
    int i;
    if (data == NULL || len <= 0)
        return h;
    for (i = 0; i < len; i++)
        h = ((h << 5) + h) ^ data[i];
    return h;
}

LAB_EXPORT int run_lab_once(const char *serial, const char *password) {
    char secret[64];
    unsigned char key[16];
    unsigned char token[12];
    int ok;
    ok = license_check(serial);
    if (!ok)
        return 0;
    derive_key(password, key, (int)sizeof(key));
    generate_token(token, (int)sizeof(token));
    if (decrypt_secret(password, secret, (int)sizeof(secret)) <= 0)
        return 0;
    return (int)(compute_checksum((const unsigned char *)secret, lab_strlen(secret)) ^ token[0] ^ key[0]);
}

int main(int argc, char **argv) {
    const char *serial = (argc > 1) ? argv[1] : "FRD-0000-0000-0000-0000";
    char secret[64];
    int n;

    printf("fridalab-target 1.0.0\n");
    printf("license_check(\"%s\") = %d\n", serial, license_check(serial));
    printf("license_check(\"FRD-2026-FRIDA-LAB!\") = %d\n", license_check("FRD-2026-FRIDA-LAB!"));
    printf("verify_serial(\"FRD-0000-0000-0000-0000\") = %d\n", verify_serial("FRD-0000-0000-0000-0000"));
    n = decrypt_secret("s3cr3t-pass", secret, (int)sizeof(secret));
    printf("decrypt_secret(\"s3cr3t-pass\") = %d (%s)\n", n, (n > 0) ? secret : "");
    printf("ssl_verify_cert(0, NULL) = %d\n", ssl_verify_cert(0, NULL));
    return 0;
}
