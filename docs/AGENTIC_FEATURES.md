# Kanz AI agent features

These features keep working when the phone is offline or the API key is missing. The app then uses ready-made lines and does not crash.

## Screen time

Parents open the parent area, enter the PIN, and choose Off, 20, 30, 45, 60, or 90 minutes. The clock runs only while the Kanz tab is visible and in use. At the limit, Zuzu shows Time to rest. The parent PIN can add 15 minutes or unlock the rest of the day. Every 20 minutes Zuzu offers a 30-second stretch. Done or Later both close it. Minutes are sent to the helper so the weekly report can show them.

## Memory

The helper remembers favourite characters, places, and activities, plus which teaching method led to a finished mission and which missions were skipped or swapped. The Planner prefers a method that already worked. Stories mention a favourite, such as Billu, when the home has a cat.

## Context tools

Before planning, the Planner checks the date, the Hijri date, Islamic moments, prayer times sent by the app, and the weather from Open-Meteo. No key is required for the weather. If a tool is slow or offline, the day stays an ordinary plan. Friday adds a Jummah mission. Ramadan adds suhoor, iftar, and sharing. The days before Eid add a card for Dadi or someone at home. Rain or heat above 40 C keeps missions indoors.

## Adaptive planning

If missions for one value are skipped or swapped 3 times in a week, the Planner tries a story about that value, then an easier mission, then a mission with a parent. When missions keep getting done, the next one is a little harder.

## Photo check

A mission photo is sent once to Gemini, which only decides whether the task is visible. It does not talk about faces. Yes counts the mission. Unclear asks for another photo. No waits for the parent PIN. If there is no key, a timeout, or an error, the mission counts and a parent can still confirm. The photo is deleted from memory and is never saved.

## Guardian

Every story line, mission title, coach line, WhatsApp message, Telegram message, parent email, and PDF sentence is checked. A word list blocks unsafe topics, links, phone numbers, emails, and hadith text that is not in the verified bank. A small model is the second check when a key exists. Unsafe text is replaced with a ready-made kind line. The feedback button link is added after that check, so the link itself is not treated as unsafe text.

## Weekly PDF

In the parent area, Download report saves a one- or two-page PDF. Share uses the phone's share sheet when it can send a file. Otherwise it downloads the PDF. On Sunday the same PDF is attached to the daily email. The page shows the child's name, the week's dates, value bars, missions, stories, prayer streak, screen time, three highlights, one parent tip, a verified hadith when one exists, and the footer Made by Kanz AI.

## Parent email

Email is the parent channel for the daily note and the feedback link. Telegram stays in the app for places where it is not blocked. On a Pakistani city the parent screen says "Not available in Pakistan". WhatsApp stays "Waiting for Meta business verification" until Meta finishes that check.

Each day, at the hour in `DAILY_EMAIL_HOUR` (default 8 pm) in the child's city time, the helper sends one email. The subject is "Kanz AI: [first name]'s day" plus the date. The page lists missions, value bars, stories and games, the prayer streak, screen time, a coach note, and a tip. A button opens `/feedback?t=` with a signed link that lasts 48 hours. On Sunday the weekly PDF is attached.

### Gmail

1. On the Google account that will send the mail, turn on 2-Step Verification.
2. Create an app password (Google Account, Security, App passwords). This is not the normal mailbox password.
3. Put the lines in `agent/.env` (see `agent/.env.example`). Do not commit them. The helper reads them with `os.getenv` and does not print the password.
   - `GMAIL_ADDRESS` (the mailbox that sends)
   - `GMAIL_APP_PASSWORD` (the app password)
   - `EMAIL_DRY_RUN=0` to send through smtp.gmail.com on port 465
   - `EMAIL_DRY_RUN=1` writes each email as `.html` and `.json` in `agent/output/email_outbox/`
   - `APP_PUBLIC_URL` is the start of the feedback button (default `http://localhost:5180`)
   - `DAILY_EMAIL_HOUR` is 0–23 in the child's city (default 20)
   - `FEEDBACK_SECRET` signs the link. If it is empty, one secret file is created in `agent/data/` and reused.
4. Restart the helper. In the parent area, under Tools, enter the parent's email, tick consent, and tap Save. Connected means it is saved. Send a test email checks the mailbox. Send today's email now sends the daily note at once, which is the path for a demo video.
5. A wrong login or a network error is logged and does not crash the helper.

### Open the feedback link on a phone

The phone and the laptop must be on the same Wi-Fi.

1. Find the laptop's local IP address (on Windows, `ipconfig`, the IPv4 address on the Wi-Fi adapter).
2. Set `APP_PUBLIC_URL` to `http://THAT-ADDRESS:5180` in `agent/.env` and restart the helper.
3. Start the app with `npm run dev` in `app/`. That script already uses `vite --host --port 5180`, so other devices on the Wi-Fi can open it.
4. Send today's email, open it, and tap "Tell Zuzu how [name] did today". The phone opens the feedback page. No PIN is asked. The signed link is the key. The same link can update that day's note until it expires. A wrong or old link shows "This link has expired".

The page asks how the day went, then which values were seen or need work, then an optional note. Submit posts to the helper. "Saw it" nudges that value up a little. "Needs work" nudges it down a little, less than a finished mission. Tomorrow's missions and story follow the note. The next daily email says what changed. Agent thinking shows these lines under the Parent feedback tag.

## Telegram

Telegram remains available where it is not blocked. For a city in Pakistan the parent screen shows "Not available in Pakistan" and hides Connect. Dubai and Abu Dhabi still show Connect. The bot code is unchanged.

### Turn it on

1. In Telegram, open @BotFather and send `/newbot`. Follow the prompts and copy the bot token.
2. Put the token in `agent/.env` (see `agent/.env.example`). Do not commit it. The helper reads `TELEGRAM_BOT_TOKEN` and does not print it.
3. Set `TELEGRAM_DRY_RUN=0` so messages are delivered. Leave it at `1` to write each outgoing message as JSON in `agent/output/telegram_outbox/` instead.
4. Leave `TELEGRAM_POLLER=1`. The helper calls getUpdates itself, so you do not need a public URL or a tunnel.
5. Restart the helper. The log line `listening with getUpdates` means the bot is on. If the token is missing, it logs once and stays quiet.
6. On a UAE city, open the parent area, tick the consent box, and tap Connect Telegram. That opens `https://t.me/<bot>?start=<code>`. The code lasts 30 minutes.
7. In Telegram, tap Start. The bot replies: "Assalamu alaikum! You will now get Kanz AI updates about [child name]." The parent screen then shows Connected.
8. A normal message becomes tomorrow's parent note. `/report` sends the weekly PDF. `/stop` pauses messages. `/start` turns them back on. `/help` lists the commands. Chats that were never linked are ignored.

## WhatsApp

Parents can save their own WhatsApp number with a consent checkbox. The child's number is never asked for. Outgoing messages are checked by the Guardian.

The parent area shows "Waiting for Meta business verification" while `WHATSAPP_DRY_RUN=1`. The dry-run outbox and the webhook stay in place for when verification is done.

### Turn it on

1. Create an app at https://developers.facebook.com and add the WhatsApp product.
2. In the API setup screen, copy the test phone number ID and the temporary token.
3. Add your own phone as a recipient and reply to the opt-in message from Meta.
4. Put the values in `agent/.env` (see `agent/.env.example`). Do not commit the token.
   - `WHATSAPP_TOKEN`
   - `WHATSAPP_PHONE_NUMBER_ID`
   - `WHATSAPP_VERIFY_TOKEN` (you choose this string)
   - `WHATSAPP_DRY_RUN=0` when you want real sends
   - `WHATSAPP_SCHEDULER=1`
5. Run a free tunnel to the helper on port 8000, for example `cloudflared tunnel --url http://localhost:8000` or `ngrok http 8000`.
6. In the Meta webhook form, set the callback URL to `https://YOUR-TUNNEL/whatsapp/webhook` and the verify token to the same `WHATSAPP_VERIFY_TOKEN`. Subscribe to messages.
7. Leave `WHATSAPP_DRY_RUN=1` to demo without Meta. Each outgoing message is a JSON file in `agent/output/whatsapp_outbox/`.

The helper sends the weekly PDF on Sunday at 8 pm and, at 6 pm, one family mission if nothing was finished that day. The same two jobs run for Telegram. Times follow the child's city: Asia/Karachi in Pakistan and Asia/Dubai in the UAE. A parent can text a note (it becomes tomorrow's parent note), `report`, `stop`, or `start`.

## Agent thinking

The Agent thinking screen tags Planner, Storyteller, Checker, Coach, Guardian, Tools, Memory, WhatsApp, Telegram, and Parent feedback. A parent can show one agent at a time. The lines are plain English. A parent note looks like: "Parent feedback: a hard day, honesty needs work. Planner chose 2 honesty missions and a story about telling the truth."
