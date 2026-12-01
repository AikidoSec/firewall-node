import * as t from "tap";
import { normalizeIP } from "./normalizeIP";

t.test("it returns IPv4 addresses unchanged", async (t) => {
  t.equal(normalizeIP("1.2.3.4"), "1.2.3.4");
  t.equal(normalizeIP("127.0.0.1"), "127.0.0.1");
});

t.test("it converts IPv4-mapped IPv6 addresses to IPv4", async (t) => {
  t.equal(normalizeIP("::ffff:1.2.3.4"), "1.2.3.4");
  t.equal(normalizeIP("::FFFF:1.2.3.4"), "1.2.3.4");
  t.equal(normalizeIP("::ffff:102:304"), "1.2.3.4");
  t.equal(normalizeIP("0:0:0:0:0:ffff:1.2.3.4"), "1.2.3.4");
});

t.test("it canonicalizes IPv6 addresses", async (t) => {
  t.equal(normalizeIP("::1"), "::1");
  t.equal(normalizeIP("2001:db8::1"), "2001:db8::1");
  t.equal(normalizeIP("2001:DB8:0:0:0:0:0:1"), "2001:db8::1");
  t.equal(
    normalizeIP("2001:0db8:0000:0000:0000:0000:0000:0001"),
    "2001:db8::1"
  );
  t.equal(
    normalizeIP("2001:db8::1"),
    normalizeIP("2001:DB8:0:0:0:0:0:1"),
    "different spellings are equal"
  );
});

t.test("it returns undefined for invalid input", async (t) => {
  t.equal(normalizeIP(""), undefined);
  t.equal(normalizeIP("invalid"), undefined);
  t.equal(normalizeIP("1.2.3"), undefined);
  t.equal(normalizeIP("256.1.1.1"), undefined);
  t.equal(normalizeIP("1.2.3.4/32"), undefined);
  t.equal(normalizeIP("2001:db8::/32"), undefined);
  t.equal(normalizeIP("[::1]"), undefined);
  t.equal(normalizeIP("1.2.3.4:80"), undefined);
  t.equal(normalizeIP(" 1.2.3.4"), undefined);
});

t.test("it rejects IPv6 addresses with a zone id", async (t) => {
  t.equal(normalizeIP("fe80::1%eth0"), undefined);
});
