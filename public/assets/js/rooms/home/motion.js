/*
 * home/motion.js: "is motion off?", cheap enough to ask every frame. The toys ask it many
 * times a frame; core/util.js reduced() builds a new media query list on every call.
 * The list made here stays live (the browser keeps .matches current), so there is no
 * listener to clean up.
 */

const mq = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

export const still = () => !!mq?.matches || document.documentElement.dataset.motion === 'off';
