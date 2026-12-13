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

Every story line, mission title, coach line, WhatsApp message, and PDF sentence is checked. A word list blocks unsafe topics, links, phone numbers, emails, and hadith text that is not in the verified bank. A small model is the second check when a key exists. Unsafe text is replaced with a ready-made kind line.

## Weekly PDF

In the parent area, Download report saves a one- or two-page PDF. Share on WhatsApp uses the phone's share sheet when it can send a file. Otherwise it downloads the PDF and opens a wa.me message. The page shows the child's name, the week's dates, value bars, missions, stories, prayer streak, screen time, three highlights, one parent tip, a verified hadith when one exists, and the footer Made by Kanz AI.

## WhatsApp

Parents can save their own WhatsApp number with a consent checkbox. The child's number is never asked for. Outgoing messages are checked by the Guardian.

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

The helper sends the weekly PDF on Sunday at 8 pm and, at 6 pm, one family mission if nothing was finished that day. Times follow the child's city: Asia/Karachi in Pakistan and Asia/Dubai in the UAE. A parent can text a note (it becomes tomorrow's parent note), `report`, `stop`, or `start`.

## Agent thinking

The Agent thinking screen tags Planner, Storyteller, Checker, Coach, Guardian, Tools, Memory, and WhatsApp. A parent can show one agent at a time. The lines are plain English.
