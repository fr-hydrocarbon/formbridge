# Demo video, 2:30 to 2:50

The script follows the app as it is built. Lines marked **TODO** need something that does not exist yet: a real run, a link, or a decision.

## Before recording

1. Put the key in `.env.local`, run `npm run eval -- --ship`, and check that the review screen opens fast for the samples. Record on a day when enough free requests are left: the eval uses many of them, and one interview takes about 40. They come back at midnight in California.
2. **Pick the form for 0:15.** It has to be one where the two readers really disagreed. Look under *Flagged* in `docs/eval.md`. The handwritten `address-change` and the glare photo `rent-help` are the likely ones. If they never disagree, show a field marked *Hard to read*, or say that they agreed. Do not stage a disagreement. **TODO**
3. Browser at 1920 × 1080, zoom 110%, no bookmarks bar, notifications off. Check that there is no *Test mode* label in the corner. If there is, the app is talking to the test script.
4. Do the interview once before recording, with the same answers, to know the questions.
5. For 0:15 to 0:30, use a new photo of the printed clinic form, not the sample. The samples open at once because their answers are stored, so the two readers would not be visible. A new photo is really read, which takes up to a minute or two. Film it all and cut the wait.

## Script

| Time | On screen | Say |
| --- | --- | --- |
| **0:00–0:15** | A phone or hand holding the printed clinic form. Slow zoom on *Member ID number* and *I agree to pay for any services…* | “This is a form from a clinic. If you read slowly, or you are still learning English, this page can stand between you and a doctor. In a KFF survey, 34% of adults with limited English said that made health forms hard to fill out.” |
| **0:15–0:22** | FormBridge. Click **Español**. Add the photo. Tick the box that the form holds nothing private. Click **Leer mi formulario** | “FormBridge starts with a photo and your language.” |
| **0:22–0:30** | The two lanes on the reading screen: *Primer lector*, *Segundo lector* | “One AI model reads every question. A second one reads the page again, without seeing the first one's answers. Then the code compares.” |
| **0:30–0:45** | Review screen. The disagreement: two readings side by side. Click **Usar esta** on the right one | “Here they disagree. The app does not pick. You look at your paper, and you decide.” **TODO: describe the real one** |
| **0:45–0:58** | Interview. Type `María López Rivera`. Two answers appear in blue on the paper | “The interview agent asks one question at a time, in Spanish. One sentence can answer two questions, and you see them land on your own paper.” |
| **0:58–1:12** | Asked for the birth date, type `3/4/1988`. The agent asks which month. Tap **3 de abril** | “Third of April or fourth of March? In a form that is a different person. The code refuses to guess, so the agent has to ask.” |
| **1:12–1:30** | Type the address in one line. Then `asma y presión alta`: two boxes are ticked in English | “She answers in Spanish. The form is filled in English. And nothing gets in without her words: every answer keeps the quote it came from.” |
| **1:30–1:45** | Open **¿Qué significa esto?** on *Member ID number*. Both languages are visible | “Every question has a short explanation, in Spanish and in English, so a helper can follow too.” |
| **1:45–2:05** | The pink list: *I agree to pay for any services…*. Then cut to the scam form: password and gift cards in pink, and the note about text aimed at AI | “Some things only you can do. FormBridge will not sign or agree for you. It will not take a password or a gift card number either. And when a form tries to give orders to the AI, you are told.” |
| **2:05–2:18** | **Descargar el formulario**. The PDF: answers in place, signature line empty. Then the Spanish answer sheet | “The result is her own form, ready to print and sign, and a sheet in Spanish that explains what is left. It is made on her device. Nothing is sent to the office.” |
| **2:18–2:30** | Results from the README | “On 10 test forms it found **TODO** of 251 questions, and read a page in about **TODO** seconds. What it got wrong is in the README too.” |
| **2:30–2:45** | Repository link and demo link | “FormBridge. Paper forms, in your language. It runs on free AI models.” **TODO: links** |

## Rules for the recording

- Use only numbers that are in the README, with their source on screen.
- Use the made-up person María López Rivera. No real names, numbers or documents.
- Waiting time may be cut, but then say so on screen: “cut: 40 seconds”.
- Keep the banner *This is not legal, medical, or immigration advice* visible at least once.
- Add captions. Part of the audience is the audience of the app.

## Four screenshots

`npm run e2e -- --real` makes them from a real run and puts them in `docs/screenshots`:

1. Review screen with a disagreement
2. Interview in Spanish with the answers on the paper
3. Finish screen with the pink and yellow sheets
4. The interview on a phone
