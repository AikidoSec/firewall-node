import * as t from "tap";
import { getRawURLPath } from "./getRawURLPath";

t.test("it returns the path without query and fragment", async (t) => {
  t.equal(getRawURLPath("/"), "/");
  t.equal(getRawURLPath("/a/b"), "/a/b");
  t.equal(getRawURLPath("/a/b?x=1"), "/a/b");
  t.equal(getRawURLPath("/a/b#frag"), "/a/b");
  t.equal(getRawURLPath("/a/b?x=1#frag"), "/a/b");
  t.equal(getRawURLPath("/a/b#frag?x=1"), "/a/b");
  t.equal(getRawURLPath("?x=1"), "");
  t.equal(getRawURLPath(""), "");
});

t.test("it does not decode or normalize the path", async (t) => {
  t.equal(getRawURLPath("/a%2Fb"), "/a%2Fb");
  t.equal(getRawURLPath("/%64ecoy?x=%20"), "/%64ecoy");
  t.equal(getRawURLPath("/A%2fB"), "/A%2fB");
  t.equal(getRawURLPath("/a%zz/b"), "/a%zz/b");
  t.equal(getRawURLPath("/a/../../etc/passwd"), "/a/../../etc/passwd");
  t.equal(getRawURLPath("/a//b/./c"), "/a//b/./c");
});

t.test("it handles absolute URLs", async (t) => {
  t.equal(getRawURLPath("http://localhost:4000/a/b?x=1"), "/a/b");
  t.equal(getRawURLPath("https://example.com/a%20b#frag"), "/a%20b");
  t.equal(getRawURLPath("http://example.com"), "");
  t.equal(getRawURLPath("http://example.com?x=1"), "");
});
