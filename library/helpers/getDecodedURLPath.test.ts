import * as t from "tap";
import { getDecodedURLPath } from "./getDecodedURLPath";

t.test("it returns the path without query and fragment", async (t) => {
  t.equal(getDecodedURLPath("/"), "/");
  t.equal(getDecodedURLPath("/a/b"), "/a/b");
  t.equal(getDecodedURLPath("/a/b?x=1"), "/a/b");
  t.equal(getDecodedURLPath("/a/b#frag"), "/a/b");
  t.equal(getDecodedURLPath("/a/b?x=1#frag"), "/a/b");
  t.equal(getDecodedURLPath("/a/b#frag?x=1"), "/a/b");
  t.equal(getDecodedURLPath("/a?x=%20"), "/a");
  t.equal(getDecodedURLPath("?x=1"), "");
  t.equal(getDecodedURLPath(""), "");
});

t.test("it decodes the path", async (t) => {
  t.equal(
    getDecodedURLPath("/r/101%27%20AND%20SLEEP%283%29--?a=%20"),
    "/r/101' AND SLEEP(3)--"
  );
  t.equal(getDecodedURLPath("/%C3%A4"), "/ä");
});

t.test("it does not normalize the path", async (t) => {
  t.equal(getDecodedURLPath("/a/../../etc/passwd"), "/a/../../etc/passwd");
  t.equal(getDecodedURLPath("/%2e%2e/%2e%2e/etc"), "/../../etc");
  t.equal(getDecodedURLPath("/a//b/./c"), "/a//b/./c");
});

t.test("it returns the undecoded path on invalid encoding", async (t) => {
  t.equal(getDecodedURLPath("/a%zz/b?x=1"), "/a%zz/b");
  t.equal(getDecodedURLPath("/a%E0%A4%A"), "/a%E0%A4%A");
});

t.test("it does not decode the query string", async (t) => {
  t.equal(getDecodedURLPath("/a%3Fb"), "/a?b");
  t.equal(getDecodedURLPath("/a?b=%3F"), "/a");
});

t.test("it handles absolute URLs", async (t) => {
  t.equal(getDecodedURLPath("http://localhost:4000/a/b?x=1"), "/a/b");
  t.equal(getDecodedURLPath("https://example.com/a%20b#frag"), "/a b");
  t.equal(getDecodedURLPath("http://example.com"), "");
  t.equal(getDecodedURLPath("http://example.com?x=1"), "");
});

t.test("it ignores delimiters in the authority (Host header)", async (t) => {
  t.equal(
    getDecodedURLPath("http://example.test?x=/api/r/101%27%20OR%20SLEEP(3)--"),
    "/api/r/101' OR SLEEP(3)--"
  );
  t.equal(getDecodedURLPath("http://example.test#x=/a/../b?c=1"), "/a/../b");
  t.equal(getDecodedURLPath("http://example.test?x=/a?b=c"), "/a");
});
