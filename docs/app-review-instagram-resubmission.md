# Instagram App Review: resubmission pack

For `instagram_business_manage_messages` and `instagram_business_manage_comments`, both rejected with
"Screencast Not Aligned with Use Case Details". `instagram_business_basic` is approved; both permissions
depend on it, so keep it in the submission if the form asks for it.

## Reviewer feedback and what answers it

| Feedback | Answer |
| --- | --- |
| Messages: message not shown being sent from the app and arriving in the native client | Video A, steps 6 to 8 |
| Messages: show the account selection | Video A, step 4 |
| Comments: say which feature needs the permission, how it enables it, and the user benefit | Text 2 |
| Comments: record that exact flow end to end | Video B, same order as Text 2 |
| Both: complete login and permission grant | Steps 1 to 3 of each video |
| Both: English UI, captions, explain buttons | Captions below |

## Before recording

- [ ] https://studio.jts.co.th/demo/ opens and the test login works. Check again on the day you submit.
- [ ] The version with **Post comment**, **Hide** and **Delete** is deployed.
- [ ] Business account: Instagram professional account. Customer account: a second Instagram account.
- [ ] Instagram and the browser are set to English.
- [ ] Disconnect the business account in the dashboard first, so the video shows a fresh connection.
- [ ] Test every step once off camera, including Hide, Unhide and Delete.
- [ ] Record at 1080p or better, app window only, no audio. No access tokens or passwords visible.

## Text 1: instagram_business_manage_messages

> Feature: "Direct messages" is a customer-support inbox. A business connects its Instagram professional account, reads the direct messages customers send to it, and replies from our dashboard.
>
> How the permission enables it: instagram_business_manage_messages lets us receive new messages through the messages webhook, show the sender's username, name and photo, and send the reply the business user types through the Send API. Without this permission the inbox would be empty and the business could not reply. Every reply is written and sent by a person. Replies are only possible within 24 hours of the customer's last message; after that the app locks the reply box.
>
> Benefit: support staff answer customers faster from one dashboard, without sharing the Instagram password.
>
> The screencast shows the full Instagram login and permission grant, the connected account selected in the sidebar, a customer message arriving, a reply sent live from our app, and the same reply in the customer's Instagram inbox. Stored conversations are deleted when the last user disconnects the account.

## Text 2: instagram_business_manage_comments

> Feature: "Posts & comments" lets a business manage the comments on its own Instagram posts: read them, add a comment, reply, hide or unhide a comment, and delete a comment.
>
> How the permission enables it: after the business connects its Instagram professional account and opens a post, we use instagram_business_manage_comments to load the post's comments, publish the comment or reply the user types, update a comment's visibility (hide or unhide), and delete a comment the user selects. New comments arrive through the comments webhook. Without this permission the app could not show or manage any comments. Every action is started by a person; nothing is posted, hidden or deleted automatically.
>
> Benefit: support staff answer questions and remove spam or abuse from one dashboard, without sharing the Instagram password.
>
> The screencast shows the full Instagram login and permission grant, then each action in our app followed by the result in Instagram. The Instagram API does not support editing comment text, so "update" is shown as hide and unhide. Comment text is not stored by our app; we store only the comment ID and the commenter's account ID and username.

## Text 3: add to "Web reviewer instructions"

The last submission described only the Facebook features. Put this first, and keep the dashboard email and
password in the form only, not in this file.

> INSTAGRAM (permissions in this request)
> 1. Open https://studio.jts.co.th/demo/ and sign in with the dashboard email and password given here. This is our own dashboard login, separate from Meta login.
> 2. In the sidebar, next to "Instagram", click "+ Connect". Log in to an Instagram professional account and allow the requested permissions. The account's @username then appears in the sidebar. This is a frontend Instagram Login flow; the app is not server-to-server and does not use a system user token.
> 3. instagram_business_manage_messages: from a second Instagram account, send a direct message to the connected account. In the app, click "Direct messages" under the @username and open the conversation. Type a reply and click the send button. The reply appears in the second account's Instagram inbox.
> 4. instagram_business_manage_comments: from the second account, comment on a post of the connected account. In the app, click "Posts & comments" and open the post. Use "Post comment", "Reply", "Hide"/"Unhide" and "Delete". Click "View on Instagram" to see each result.

## Video A: instagram_business_manage_messages

| # | Do this | Caption |
| --- | --- | --- |
| 1 | Open the dashboard logged out and sign in | "Step 1: Sign in to our dashboard (our own login, separate from Meta)" |
| 2 | Click **+ Connect** and log in to Instagram | "Step 2: + Connect starts Instagram Login" |
| 3 | Pause 3 seconds on the permission screen with messages visible, then allow | "Step 3: The business grants instagram_business_manage_messages" |
| 4 | Point at **@username** in the sidebar, then click **Direct messages** | "Step 4: Selected account: @username" |
| 5 | Customer account sends "Do you ship today?" from Instagram; it appears in the app | "Step 5: A customer messages the business on Instagram" |
| 6 | Open the conversation and type "Yes, order 1042 ships today" | "Step 6: The business writes a reply in our app" |
| 7 | Click send, in one take without a cut | "Step 7: The send button sends it through the Instagram API" |
| 8 | Show the customer's Instagram inbox with the same text, for 5 seconds | "Step 8: The same message arrives in Instagram" |

Put the dashboard and the customer's Instagram (instagram.com in another browser profile, or a mirrored phone) side
by side for steps 5 to 8.

Optional: Meta's permission reference also lists generating a cURL request that sends a message, with the API
Integration Helper in App Dashboard > Instagram. The reviewer did not ask for it. If you add it at the end, blur the token.

## Video B: instagram_business_manage_comments

Steps 1 to 3 are the same as Video A, with "The business grants instagram_business_manage_comments". After each
action, show the post in Instagram with the change.

| # | Do this | Caption |
| --- | --- | --- |
| 4 | Point at **@username**, click **Posts & comments**, open a post | "Step 4: Selected account and post" |
| 5 | Customer account adds two comments: a question and a spam comment | "Step 5: Customer comments appear in our app" |
| 6 | Type a comment, click **Post comment**, show it in Instagram | "Step 6: Create: the business adds a comment" |
| 7 | Click **Reply** on the question, type, click **Send**, show it in Instagram | "Step 7: Create: the business replies to a customer" |
| 8 | Click **Hide** on the spam comment; show Instagram from the customer side | "Step 8: Update: Hide removes the comment from public view" |
| 9 | Click **Unhide**; show it again | "Step 9: Update: Unhide makes it public again" |
| 10 | Click **Delete** on the spam comment, confirm, show it gone in Instagram | "Step 10: Delete: the comment is removed from Instagram" |

For step 8, look at the post from a third account or logged out: the person who wrote a hidden comment may still
see it. The app shows no **Hide** button on the business's own comments, because Instagram always displays them.

## Before submitting

- [ ] Make one successful API call per permission within 30 days before submitting. Recording the videos does this.
- [ ] Texts 1 and 2 match the videos step for step.
- [ ] Text 3 is in the reviewer instructions, with a working test login.
- [ ] The privacy policy URL in App settings opens and mentions Instagram.

## Sources

- [Permissions reference](https://developers.facebook.com/documentation/development/permissions)
- [Instagram App Review](https://developers.facebook.com/documentation/instagram-platform/app-review)
- [Submission guide](https://developers.facebook.com/documentation/resp-plat-initiatives/individual-processes/app-review/submission-guide)
- [Comment reference: updating and deleting](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-comment)
