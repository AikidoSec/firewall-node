import * as t from "tap";
import { getIpRateLimitBucket } from "./getIpRateLimitBucket";

t.test("it groups only native IPv6 addresses by /64", (t) => {
  const cases = [
    ["2001:db8:0:1::1", "2001:0DB8:0000:0001:abcd:0:0:2", true],
    ["2001:db8:0:1::1", "2001:db8:0:2::1", false],
    ["fe80::1%en0", "fe80::2%2", true],
    ["192.0.2.1", "192.0.2.2", false],
    ["::ffff:192.0.2.1", "0:0:0:0:0:ffff:c000:201", true],
    ["::ffff:192.0.2.1", "0:0:0:0:0:ffff:c000:202", false],
    ["::ffff:192.0.2.1", "192.0.2.1", true],
    ["2001:db8::1/64", "2001:db8::2", false],
  ] as const;

  for (const [first, second, shareBucket] of cases) {
    t.equal(
      getIpRateLimitBucket(first) === getIpRateLimitBucket(second),
      shareBucket,
      `${first} and ${second}`
    );
  }
  t.end();
});
