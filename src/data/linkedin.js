/**
 * LinkedIn posts to list under "writing" (source "linkedin" in /api/feed).
 *
 * LinkedIn offers no public API for reading a member's own posts: the Posts
 * API needs an approved partner app plus the member's OAuth token, and the
 * public pages block scraping. So posts are copied in here by hand; the feed
 * picks them up on its next refresh (within 6 hours, or at once after a
 * deploy in a data centre with a cold cache).
 *
 * @typedef {Object} LinkedInPost
 * @property {string} title   Headline to show; the post's first line works well
 * @property {string} date    "YYYY-MM-DD"
 * @property {string} url     The post's permalink (https://www.linkedin.com/posts/...)
 * @property {string} [desc]  One-sentence summary
 * @property {number} [words] Word count, to show a read time
 * @property {string} [image] Absolute https image URL
 *
 * Example:
 *   {
 *     title: "Presenting our daratumumab review at WMRC",
 *     date: "2027-01-30",
 *     url: "https://www.linkedin.com/posts/...",
 *     desc: "Slides and a few notes from the talk.",
 *   }
 *
 * @type {LinkedInPost[]}
 */
export const LINKEDIN_POSTS = [];
