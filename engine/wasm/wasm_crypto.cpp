/**
 * @file engine/wasm/wasm_crypto.cpp
 * @brief Self-contained MD5/SHA-1/SHA-256 for the RetDec WebAssembly port.
 *
 * Upstream RetDec calls OpenSSL for the three one-shot hash helpers used by
 * fileformat. OpenSSL is not shipped in the WebAssembly build, so this file
 * provides the same functions without an external dependency. The algorithms
 * follow FIPS 180-4 (SHA-1/SHA-256) and RFC 1321 (MD5). CRC32 stays in the
 * upstream CRC32 helper is wrapped here as well.
 */

#include <cmath>
#include <cstdint>
#include <cstring>
#include <vector>

#include "retdec/fileformat/utils/crypto.h"
#include "retdec/utils/conversion.h"
#include "retdec/utils/crc32.h"

namespace retdec {
namespace fileformat {

namespace {

inline std::uint32_t rotl32(std::uint32_t x, unsigned n) {
	n &= 31u;
	return n == 0 ? x : ((x << n) | (x >> (32u - n)));
}

inline std::uint32_t rotr32(std::uint32_t x, unsigned n) {
	n &= 31u;
	return n == 0 ? x : ((x >> n) | (x << (32u - n)));
}

inline std::uint32_t loadLe32(const unsigned char* p) {
	return static_cast<std::uint32_t>(p[0])
		| (static_cast<std::uint32_t>(p[1]) << 8)
		| (static_cast<std::uint32_t>(p[2]) << 16)
		| (static_cast<std::uint32_t>(p[3]) << 24);
}

inline void storeLe32(unsigned char* p, std::uint32_t v) {
	p[0] = static_cast<unsigned char>(v);
	p[1] = static_cast<unsigned char>(v >> 8);
	p[2] = static_cast<unsigned char>(v >> 16);
	p[3] = static_cast<unsigned char>(v >> 24);
}

inline std::uint32_t loadBe32(const unsigned char* p) {
	return (static_cast<std::uint32_t>(p[0]) << 24)
		| (static_cast<std::uint32_t>(p[1]) << 16)
		| (static_cast<std::uint32_t>(p[2]) << 8)
		| static_cast<std::uint32_t>(p[3]);
}

inline void storeBe32(unsigned char* p, std::uint32_t v) {
	p[0] = static_cast<unsigned char>(v >> 24);
	p[1] = static_cast<unsigned char>(v >> 16);
	p[2] = static_cast<unsigned char>(v >> 8);
	p[3] = static_cast<unsigned char>(v);
}

std::string digestToHex(const unsigned char* digest, std::size_t size) {
	std::string hex;
	retdec::utils::bytesToHexString(
		std::vector<unsigned char>(digest, digest + size), hex, 0, 0, false);
	return hex;
}

// ---------------------------------------------------------------------------
// MD5 (RFC 1321)
// ---------------------------------------------------------------------------

void md5Block(std::uint32_t state[4], const unsigned char block[64]) {
	static const unsigned shifts[64] = {
		7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
		5,  9, 14, 20, 5,  9, 14, 20, 5,  9, 14, 20, 5,  9, 14, 20,
		4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
		6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21
	};
	std::uint32_t m[16];
	for (int i = 0; i < 16; ++i) {
		m[i] = loadLe32(block + i * 4);
	}

	std::uint32_t a = state[0];
	std::uint32_t b = state[1];
	std::uint32_t c = state[2];
	std::uint32_t d = state[3];

	for (unsigned i = 0; i < 64; ++i) {
		std::uint32_t f = 0;
		unsigned g = 0;
		if (i < 16) {
			f = (b & c) | (~b & d);
			g = i;
		} else if (i < 32) {
			f = (d & b) | (~d & c);
			g = (5 * i + 1) % 16;
		} else if (i < 48) {
			f = b ^ c ^ d;
			g = (3 * i + 5) % 16;
		} else {
			f = c ^ (b | ~d);
			g = (7 * i) % 16;
		}
		// K[i] = floor(abs(sin(i + 1)) * 2^32), computed in double.
		const double s = std::sin(static_cast<double>(i + 1));
		const std::uint32_t k = static_cast<std::uint32_t>(
			std::floor(std::fabs(s) * 4294967296.0));
		const std::uint32_t tmp = d;
		d = c;
		c = b;
		b = b + rotl32(a + f + k + m[g], shifts[i]);
		a = tmp;
	}

	state[0] += a;
	state[1] += b;
	state[2] += c;
	state[3] += d;
}

} // anonymous namespace

std::string getCrc32(const unsigned char *data, std::uint64_t length) {
	retdec::utils::CRC32 crc;
	return crc(data, length);
}

std::string getMd5(const unsigned char* data, std::uint64_t length) {
	std::uint32_t state[4] = {
		0x67452301u, 0xefcdab89u, 0x98badcfeu, 0x10325476u
	};

	std::uint64_t offset = 0;
	while (length - offset >= 64) {
		md5Block(state, data + offset);
		offset += 64;
	}

	unsigned char tail[128] = {};
	const std::size_t remaining = static_cast<std::size_t>(length - offset);
	if (remaining > 0 && data) {
		std::memcpy(tail, data + offset, remaining);
	}
	tail[remaining] = 0x80;
	const std::size_t finalSize = remaining < 56 ? 64 : 128;
	const std::uint64_t bitLength = length * 8u;
	storeLe32(tail + finalSize - 8, static_cast<std::uint32_t>(bitLength));
	storeLe32(
		tail + finalSize - 4, static_cast<std::uint32_t>(bitLength >> 32));
	md5Block(state, tail);
	if (finalSize == 128) {
		md5Block(state, tail + 64);
	}

	unsigned char digest[16];
	for (int i = 0; i < 4; ++i) {
		storeLe32(digest + i * 4, state[i]);
	}
	return digestToHex(digest, sizeof(digest));
}

// ---------------------------------------------------------------------------
// SHA-1 (FIPS 180-4)
// ---------------------------------------------------------------------------

namespace {

void sha1Block(std::uint32_t state[5], const unsigned char block[64]) {
	std::uint32_t w[80];
	for (int i = 0; i < 16; ++i) {
		w[i] = loadBe32(block + i * 4);
	}
	for (int i = 16; i < 80; ++i) {
		w[i] = rotl32(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
	}

	std::uint32_t a = state[0];
	std::uint32_t b = state[1];
	std::uint32_t c = state[2];
	std::uint32_t d = state[3];
	std::uint32_t e = state[4];

	for (unsigned i = 0; i < 80; ++i) {
		std::uint32_t f = 0;
		std::uint32_t k = 0;
		if (i < 20) {
			f = (b & c) | (~b & d);
			k = 0x5a827999u;
		} else if (i < 40) {
			f = b ^ c ^ d;
			k = 0x6ed9eba1u;
		} else if (i < 60) {
			f = (b & c) | (b & d) | (c & d);
			k = 0x8f1bbcdcu;
		} else {
			f = b ^ c ^ d;
			k = 0xca62c1d6u;
		}
		const std::uint32_t temp = rotl32(a, 5) + f + e + k + w[i];
		e = d;
		d = c;
		c = rotl32(b, 30);
		b = a;
		a = temp;
	}

	state[0] += a;
	state[1] += b;
	state[2] += c;
	state[3] += d;
	state[4] += e;
}

} // anonymous namespace

std::string getSha1(const unsigned char* data, std::uint64_t length) {
	std::uint32_t state[5] = {
		0x67452301u, 0xefcdab89u, 0x98badcfeu, 0x10325476u, 0xc3d2e1f0u
	};

	std::uint64_t offset = 0;
	while (length - offset >= 64) {
		sha1Block(state, data + offset);
		offset += 64;
	}

	unsigned char tail[128] = {};
	const std::size_t remaining = static_cast<std::size_t>(length - offset);
	if (remaining > 0 && data) {
		std::memcpy(tail, data + offset, remaining);
	}
	tail[remaining] = 0x80;
	const std::size_t finalSize = remaining < 56 ? 64 : 128;
	const std::uint64_t bitLength = length * 8u;
	storeBe32(tail + finalSize - 8, static_cast<std::uint32_t>(bitLength >> 32));
	storeBe32(tail + finalSize - 4, static_cast<std::uint32_t>(bitLength));
	sha1Block(state, tail);
	if (finalSize == 128) {
		sha1Block(state, tail + 64);
	}

	unsigned char digest[20];
	for (int i = 0; i < 5; ++i) {
		storeBe32(digest + i * 4, state[i]);
	}
	return digestToHex(digest, sizeof(digest));
}

// ---------------------------------------------------------------------------
// SHA-256 (FIPS 180-4)
// ---------------------------------------------------------------------------

namespace {

void sha256Block(std::uint32_t state[8], const unsigned char block[64]) {
	static const std::uint32_t k[64] = {
		0x428a2f98u, 0x71374491u, 0xb5c0fbcfu, 0xe9b5dba5u,
		0x3956c25bu, 0x59f111f1u, 0x923f82a4u, 0xab1c5ed5u,
		0xd807aa98u, 0x12835b01u, 0x243185beu, 0x550c7dc3u,
		0x72be5d74u, 0x80deb1feu, 0x9bdc06a7u, 0xc19bf174u,
		0xe49b69c1u, 0xefbe4786u, 0x0fc19dc6u, 0x240ca1ccu,
		0x2de92c6fu, 0x4a7484aau, 0x5cb0a9dcu, 0x76f988dau,
		0x983e5152u, 0xa831c66du, 0xb00327c8u, 0xbf597fc7u,
		0xc6e00bf3u, 0xd5a79147u, 0x06ca6351u, 0x14292967u,
		0x27b70a85u, 0x2e1b2138u, 0x4d2c6dfcu, 0x53380d13u,
		0x650a7354u, 0x766a0abbu, 0x81c2c92eu, 0x92722c85u,
		0xa2bfe8a1u, 0xa81a664bu, 0xc24b8b70u, 0xc76c51a3u,
		0xd192e819u, 0xd6990624u, 0xf40e3585u, 0x106aa070u,
		0x19a4c116u, 0x1e376c08u, 0x2748774cu, 0x34b0bcb5u,
		0x391c0cb3u, 0x4ed8aa4au, 0x5b9cca4fu, 0x682e6ff3u,
		0x748f82eeu, 0x78a5636fu, 0x84c87814u, 0x8cc70208u,
		0x90befffau, 0xa4506cebu, 0xbef9a3f7u, 0xc67178f2u
	};

	std::uint32_t w[64];
	for (int i = 0; i < 16; ++i) {
		w[i] = loadBe32(block + i * 4);
	}
	for (int i = 16; i < 64; ++i) {
		const std::uint32_t s0 = rotr32(w[i - 15], 7)
			^ rotr32(w[i - 15], 18) ^ (w[i - 15] >> 3);
		const std::uint32_t s1 = rotr32(w[i - 2], 17)
			^ rotr32(w[i - 2], 19) ^ (w[i - 2] >> 10);
		w[i] = w[i - 16] + s0 + w[i - 7] + s1;
	}

	std::uint32_t a = state[0];
	std::uint32_t b = state[1];
	std::uint32_t c = state[2];
	std::uint32_t d = state[3];
	std::uint32_t e = state[4];
	std::uint32_t f = state[5];
	std::uint32_t g = state[6];
	std::uint32_t h = state[7];

	for (unsigned i = 0; i < 64; ++i) {
		const std::uint32_t s1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
		const std::uint32_t ch = (e & f) ^ (~e & g);
		const std::uint32_t temp1 = h + s1 + ch + k[i] + w[i];
		const std::uint32_t s0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
		const std::uint32_t maj = (a & b) ^ (a & c) ^ (b & c);
		const std::uint32_t temp2 = s0 + maj;

		h = g;
		g = f;
		f = e;
		e = d + temp1;
		d = c;
		c = b;
		b = a;
		a = temp1 + temp2;
	}

	state[0] += a;
	state[1] += b;
	state[2] += c;
	state[3] += d;
	state[4] += e;
	state[5] += f;
	state[6] += g;
	state[7] += h;
}

} // anonymous namespace

std::string getSha256(const unsigned char* data, std::uint64_t length) {
	std::uint32_t state[8] = {
		0x6a09e667u, 0xbb67ae85u, 0x3c6ef372u, 0xa54ff53au,
		0x510e527fu, 0x9b05688cu, 0x1f83d9abu, 0x5be0cd19u
	};

	std::uint64_t offset = 0;
	while (length - offset >= 64) {
		sha256Block(state, data + offset);
		offset += 64;
	}

	unsigned char tail[128] = {};
	const std::size_t remaining = static_cast<std::size_t>(length - offset);
	if (remaining > 0 && data) {
		std::memcpy(tail, data + offset, remaining);
	}
	tail[remaining] = 0x80;
	const std::size_t finalSize = remaining < 56 ? 64 : 128;
	const std::uint64_t bitLength = length * 8u;
	storeBe32(tail + finalSize - 8, static_cast<std::uint32_t>(bitLength >> 32));
	storeBe32(tail + finalSize - 4, static_cast<std::uint32_t>(bitLength));
	sha256Block(state, tail);
	if (finalSize == 128) {
		sha256Block(state, tail + 64);
	}

	unsigned char digest[32];
	for (int i = 0; i < 8; ++i) {
		storeBe32(digest + i * 4, state[i]);
	}
	return digestToHex(digest, sizeof(digest));
}

} // namespace fileformat
} // namespace retdec
