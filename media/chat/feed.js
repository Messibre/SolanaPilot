// The scrolling part of the panel. It follows new content until the user scrolls up to read.
import { byId } from "./dom.js";

const feed = byId("feed");
export const log = byId("log");

const NEAR_END = 80;
let isFollowing = true;
let last = { top: 0, height: 0 };

/** true while a question is open: it stays where the user reads it. */
let isHeld = false;

const toEnd = () => {
  feed.scrollTop = feed.scrollHeight;
};

feed.addEventListener("scroll", () => {
  const { scrollTop: top, scrollHeight: height, clientHeight } = feed;
  const isAtEnd = height - top - clientHeight < NEAR_END;
  // Content that got shorter also moves the page up, but only a person scrolls up in the same content.
  const isMovedUp = top < last.top && height >= last.height;
  if (isAtEnd) isFollowing = !isHeld;
  else if (isMovedUp) isFollowing = false;
  last = { top, height };
});
new ResizeObserver(() => {
  if (isFollowing) toEnd();
}).observe(log);

export function follow() {
  isHeld = false;
  isFollowing = true;
  toEnd();
}

/** false while the user reads something further up. */
export const canMove = () => isFollowing || isHeld;

/** Tells whether half of `node`, or of the panel, can be seen. Returns how to stop. */
export function watch(node, onChange) {
  const check = (entries) => {
    const { intersectionRect, boundingClientRect } = entries.at(-1);
    onChange(intersectionRect.height * 2 >= Math.min(boundingClientRect.height, feed.clientHeight));
  };
  const observer = new IntersectionObserver(check, { root: feed, threshold: [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.8, 1] });
  observer.observe(node);
  return () => observer.disconnect();
}

/** Brings a question into view: all of it, or its beginning when it is taller than the panel. */
export function reveal(node) {
  const isTall = node.offsetHeight > feed.clientHeight - 32;
  isHeld = true;
  isFollowing = false;
  node.scrollIntoView({ block: isTall ? "start" : "nearest" });
}
