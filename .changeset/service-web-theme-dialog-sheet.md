---
'@be-music/service-web-theme': minor
---

The theme includes `dialog.css`, which turns dialogs into half-height sheets below 640 px. Use `dialogCloseTemplate` on the server or client for the same close button as the sign-in and sign-up panels. Dialog bodies and lists with `scroll-fade` fade at overflowing edges in browsers with scroll-driven animations.

Pass `notifications` to the header or use `notificationBellTemplate` to show an unread count and a popover of recent notifications. Use `brandNameTemplate` to shorten service names on small screens. The Registry header shows “Registry” at widths up to 430 px.

The client exports `showActivity`, `watchPageLoads` and `startAction` for page progress bars and button spinners. The theme includes their styles in `activity.css`.
