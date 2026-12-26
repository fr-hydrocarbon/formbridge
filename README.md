# FormBridge

[![Checks](https://github.com/fr-hydrocarbon/formbridge/actions/workflows/ci.yml/badge.svg)](https://github.com/fr-hydrocarbon/formbridge/actions/workflows/ci.yml)

![A paper form. Beside it, on a yellow slip, the question for the date of birth in Spanish, and the spoken answer lands in the right box as 05/03/1988.](docs/cover.png)

**Paper forms, in your language.** Take a photo of a form. FormBridge explains each question, asks for your answers in your language, and gives you a filled form to print and sign.

Built for ForgeHacks December 2026, track *AI for Social Good*.

- **Film, 2:47 minutes: https://youtu.be/GG5Z8AYDZyY** (made with `npm run film -- --real`, see [docs/DEMO.md](docs/DEMO.md))
- Live demo: https://formbridge-tawny.vercel.app (free, so it is not private: use a sample form or made-up answers)
- Screenshots: [four of them below](#what-it-looks-like), taken while the real AI answered

> This is not legal, medical, or immigration advice. Confirm with the issuing office before submitting. FormBridge never submits anything.

## In short

- **Nothing gets on the form without your own words.** The AI can only write through a tool, and ordinary code rejects every answer that no quote from you backs up.
- **Two different AI models read every page.** The second one never sees what the first one answered. Where they disagree, you see both readings and decide.
- **It reads what you agree to.** Having to pay, giving a permission and giving up a right are marked before you sign. If a form asks for passwords or gift cards, the app warns you.
- **Measured, with every mistake in the open.** 249 of 251 questions found, 35 of 35 signatures, consent boxes and secrets left to the person, 70 of 70 facts right after five interviews, and 69 in each of the four runs before that. [All results](#results).

## Try it in two minutes

You need no form of your own, and made-up answers are fine.

1. Open the [live demo](https://formbridge-tawny.vercel.app), choose a language, take the sample **Credit union: corrected number** and tap **Read my form**. Somebody wrote one digit over another, and the two AI models did not read the same number. Look at the writing and decide. (The samples have been read before, so the result is there within seconds.)
2. Start over with the sample **Clinic: new patient**. On the review screen, look at **You may have to pay** and **You give permission**. Then tap **Start the questions**.
3. Answer: *My name is Maria Lopez and I was born on 3/4/1988.* The name lands on the paper. The date does not, because it can be two different days. FormBridge asks which one you mean.
4. Tap **Stop here and see my form**, and download the PDF.
5. Start over with the sample **"You have won a prize"** to see what the app says about a form that nobody should fill in.

## The problem

A clinic, a school or a benefits office hands you a paper form. If you read slowly, or are still learning the language of the form, that sheet of paper can decide whether you get care, a place at school or help with the rent.

- 28% of working-age adults in the United States scored at Level 1 or below in literacy in 2023, up from 19% in 2017. ([National Center for Education Statistics](https://ies.ed.gov/learn/press-release/u-s-adults-score-par-international-average-literacy-skills-below-international-average-numeracy-and), December 2024)
- About 26 million people in the United States speak English less than very well. In a 2023 survey, 34% of adults with limited English said this had made it hard for them to fill out forms for a health care provider in the past three years. ([KFF](https://kff.org/racial-equity-and-health-policy/language-barriers-in-health-care-findings-from-the-kff-survey-on-racism-discrimination-and-health), May 2024)

FormBridge is for those people, and for the relatives, librarians and volunteers who help them.

## What it does

1. **Photo or PDF.** Up to 3 pages, from a phone or a computer. A page that was photographed sideways is turned by itself.
2. **Review.** Two AI readers look at every question. Where they disagree, you see both readings under a close-up of your own paper, and you decide. Every decision can be taken back.
3. **Fine print.** Another look at the page is only for what you agree to when you sign: having to pay, giving a permission, giving up a right. Each clause gets a reason in plain words. If the form wants a password, gift cards or money first, the app warns you.
4. **Interview.** One question at a time, in your language, next to the spot on your own paper where the answer will go. You can answer several questions in one sentence. Questions and explanations can be read aloud.
5. **Finished form.** A PDF with your answers in the right places, and a sheet in your language: what only you can do, what to bring, and until when.

### What it looks like

| The readers disagree, and you decide | One question at a time, on your own paper |
| --- | --- |
| ![Review screen. A photo of a form with a number on every question. Beside it a close-up of a member number in which one digit was written over, the two readings 40071836 and 400717836, and a button under each.](docs/screenshots/1-review.png) | ![Interview in Spanish. The name stands on the paper already, the space for the date of birth is marked in yellow, and the question asks for that date.](docs/screenshots/2-interview.png) |
| **What only you can do stays with you** | **The same on a phone, in 15 languages** |
| ![Last screen in Spanish. The filled form, and beside it a pink sheet with the boxes and the signature that are left to the person. One of them is marked: you may have to pay.](docs/screenshots/3-finish.png) | ![Three phones. The first screen in Arabic, written from right to left, the interview in Spanish, and the first screen in Hindi.](docs/phones.png) |

The form, the clinic, the credit union and the people do not exist. `npm run e2e -- --real` took the pictures, so the answers are those of the real models.

Everything is there in 15 languages: the questions, the explanations, the buttons and the notices. On a phone that is set to one of them, the app opens in that language.

## Five rules the code enforces

These are not requests to a model. They are checks in [`lib/form`](lib/form), and they are tested.

**No answer without your words.** The interview agent can only write on the form through a tool, and the tool wants a quote. If the quote is not in something you typed, the answer is rejected. The digits of ID numbers, phone numbers and amounts have to match the quote one by one, and so do the day and the year of a date. If you only say "May 2020", nobody adds a day. A number that the agent worked out itself needs your yes. The final screen shows every answer next to the words it came from.

**No guessing between 3 April and March 4.** "3/4/1988" means different days in different countries. The tool refuses such a date until you have said which month you mean.

**No question is dropped in silence.** "I don't know" only counts for a question that was asked. We added this after the first interviews with a real model. It had skipped a question by itself, and quoted the person's answer to a different one as the reason.

**Only you sign.** Signatures, consent boxes and anything that asks for a password, a one-time code or a gift card cannot be filled in by the app. They go on a pink list for you to read first.

**Silence is not an all-clear.** If the fine print of a page could not be checked, the review screen, the last screen and the printed sheet all say so. A failed check never looks like "nothing found".

## How it works

![Architecture: device, server and Gemini API](docs/architecture.svg)

| Component | Model | What it does | What the code checks |
| --- | --- | --- | --- |
| **A. First reader** [`extract.ts`](lib/ai/extract.ts) | Gemini Helium | Reads the page picture and returns strict JSON: title, issuer, sections, and for each field its label, type, options, required mark, who has to fill it in, existing handwriting and position | A Zod schema, then rules a schema cannot express: unique ids, boxes inside the page, at least two options for a choice. If something is wrong, one retry with the exact list of errors |
| **B. Second reader** [`verify.ts`](lib/ai/verify.ts) | Gemini 3.5 Flash-Lite | A separate call to a **different model**. It gets the picture and the questions, **but not the first reader's answers**, and reads for itself: the wording, the handwriting, the choices, whether an answer is required and who has to give it. It also lists questions the first reader missed | [`compare.ts`](lib/form/compare.ts) compares the two readings, and the person sees every difference. One or two **decoys**, questions that are not on the page, are hidden in the list. If the second reader accepts one, its approvals for that page do not count, and the person is told |
| **C. Interview agent** [`interview.ts`](lib/ai/interview.ts) | Gemini 3.1 Flash-Lite, tool use | Asks the next question in the person's language and records answers with `listMissing`, `getField`, `setField` and `validateForm` | Every rule above, on every tool call. The app also decides which tools the agent may use at each step, and when the form is finished |
| **D. Explainer** [`explain.ts`](lib/ai/explain.ts) | Gemini 3.1 Flash-Lite | One or two sentences for each field, in English and the chosen language, in parallel groups of twelve | Measures the reading grade of the English. Above grade 8, the group goes back once |
| **E. Risk scan** [`scan.ts`](lib/ai/scan.ts) | Gemini 3.5 Flash-Lite | Reads what stands between the questions: what the person agrees to, pays, allows or gives up, requests for secrets or money, papers to bring and deadlines. Every flag quotes the words on the page and says in plain language what they mean for the person | [`fine-print.ts`](lib/form/fine-print.ts) ties each flag to a question that exists, or shows it on its own with its quote. The scan can only add warnings: what the app keeps its hands off does not depend on it. The model names what it sees, and the code decides when that adds up to a scam warning |

Some details that matter:

- **Free, with a stand-by for every job.** All five parts run on Google's free plan, which counts requests for each model separately. When a model is busy or used up for the day, or refuses a harmless page, its stand-by takes over. A question can also hang in Google's queue, so after 5 to 20 seconds of silence the next model is asked too, and the first complete answer counts ([`run.ts`](lib/ai/run.ts), [`models.ts`](lib/ai/models.ts)). The two readers never share a model, not even through their stand-bys. The usage log names the model that really answered.
- **The rules do not depend on the model.** They are ordinary code between the model and the form, so they came through unchanged when we moved from one AI provider to another.
- **Ink lands where a person would write.** Models only know roughly where a place is on the page, and a stand-by model can be a whole line off. So the browser takes that place as a hint, finds the printed line or tick box in the picture, and writes along it, even if the photo is tilted ([`snap.ts`](lib/image/snap.ts)). This is plain image processing without AI. It runs in the background on the person's device, and it is [measured separately](#where-the-ink-lands).
- **Pictures, not PDFs.** Every page is sent as a picture of about 1,700 × 2,200 px at the highest detail setting, turned upright first. PDF pages are drawn in the browser for this, so a scan and a PDF go the same way ([`fit.ts`](lib/image/fit.ts)).
- **Text on a form is data.** Forms can contain sentences that try to steer an AI. Form text only ever reaches a model as a picture, a tool result or a JSON value, never as part of a system prompt. If a page has text aimed at AI tools, the person is shown that text. One of the samples is a scam form that does this.
- **Made for a cheap phone.** "Back" goes one screen back instead of losing every answer. Photos come out upright however the phone was held. A broken connection is called by its name, and the last step, making the PDF, works without one. The browser tests go through all of this, measure every screen in all 15 languages down to 320 pixels wide, and run in the engines of Chrome, Safari and Firefox. On all six screens they also look for accessibility mistakes with axe (WCAG A and AA) and find none. That does not replace a test with people who use a screen reader.
- **Read aloud on the device.** Questions, explanations and warnings can be read aloud. Some voices of a browser send the text to a server first, and a question can repeat something you said. So only voices that live on the device are used, and where there is none for a language, the button is not there ([`speech.ts`](lib/client/speech.ts)).
- **Parts for someone else.** Many forms have a section for an employer or a doctor. FormBridge recognises these, leaves them empty and tells you whom to take the form to.

## Results

<!-- eval:start -->
Run on 2026-12-26. [Full report](docs/eval.md), with every mistake.

| Measure | Result |
| --- | ---: |
| Field recall: real fields that were found | 249/251 (99.2%) |
| Precision: listed fields that are real | 249/256 (97.2%) |
| Value accuracy: handwriting read exactly | 14/14 (100.0%) |
| Blank spaces reported as blank | 235/237 (99.1%) |
| Disagreement rate: fields the second reader flagged | 0/256 (0.0%) |
| First-reader mistakes the second reader flagged | 0/9 (0.0%) |
| Correct fields flagged by mistake | 0/247 (0.0%) |
| Planted mistakes caught by the second reader | 56/60 (93.3%) |
| Planted fake fields caught by the second reader | 22/22 (100.0%) |
| Crosses that land inside the printed tick box | 88/88 (100.0%) |
| Answers within 2 mm of their printed line | 169/170 (99.4%) |
| Right type | 247/249 (99.1%) |
| Required mark right | 249/249 (100.0%) |
| Signatures, consent boxes and secrets that the app leaves to the person | 35/35 (100.0%) |
| Ordinary questions that the app asks | 178/178 (100.0%) |
| Risk scan: clauses it flagged | 23/23 (100.0%) |
| Risk scan: its flags that are on a labelled clause | 23/23 (100.0%) |
| Papers to bring and deadlines that it found | 6/7 (85.7%) |
| Scam warning on a scam form | 1/1 (100.0%) |
| Scam warning on an honest form | 0/9 (0.0%) |
| Knows who has to fill it in | 249/249 (100.0%) |
| Printed choices complete | 31/31 (100.0%) |
| One-letter boxes counted right | 27/28 (96.4%) |
| Interview: facts that ended up right on the form | 70/70 (100.0%) |
| Of these, with people the agent was never tuned on | 34/34 (100.0%) |

The line finder was built with these forms, so the two numbers about crosses and lines say little about other forms. `npm run check:places` tests it on forms that it had never seen.
<!-- eval:end -->

**One form had to be read a second time.** The first full run that day found 229 of 251 questions, because it refused the photo of the school bus form ([its report](docs/eval-first-run.md)). That photo lies on its side. The AI took left for right, so the app turned the page the wrong way, and it only tried once. Now it tries every way up before it gives up ([`upright.ts`](lib/image/upright.ts)). The table shows the answers of the first run, with a new reading of that one form. Models and prompts were the same.

**The interviews ran five times.** First a correction to the line finder moved some frames a little, then the rules for the agent became stricter, three times. Each time all five conversations started again, the last two times on 26 December. In each of the first four runs 69 of 70 facts were right, and in the fifth all 70. In the first run the agent wrote "2 months" where the form only wants the number. That was one of the two people it had never been tuned on, so 33 of their 34 facts were right then, and all 34 in every run since. In the second run it left a name in Arabic letters on an English form. The app now refuses that in code. In the third run it was refused, and then the agent left the name out altogether. We forbade that, and in the fourth run it did the same thing one question later. Now the conversation remembers such a name. The table shows the fifth run. The agent answers a little differently every time, so expect a fact to go wrong now and then. In the evening, a few rules about dates were corrected once more. Every date and number from these five conversations was sent through them again, without the AI, and all stayed the same.

**The risk scan found all 23 clauses, each for the right reason, and raised no false alarm.** Ten of them are on the seven forms it had never been tuned on. That is a small number, so expect it to miss some in real life. It did miss one of seven reminders: the Spanish Medicare form says in two places that another form has to go with it, and the scan reported only one of them.

**One scan took 14 minutes.** It sat in Google's queue, and no stand-by was left to step in. In the app, the wait ends after 100 seconds with a notice that the fine print was not checked. Since then a call that gives no sign of life for 45 seconds is given up and asked again ([`run.ts`](lib/ai/run.ts)).

**The second reader raised no objection.** The first reader made nine small mistakes: it listed five spaces that are for the office, worded two questions differently from the labels, and got the type of two answers wrong. All nine got past the second reader. So the planted mistakes say more about it. It caught 56 of 60, and all 22 questions that do not exist.

**The first choice was often too slow.** Of 16 page readings, Gemini Helium gave 5 and its stand-by 3.1 Flash-Lite gave 11. The numbers show what a visitor gets on the free plan while Google's service is busy, not what the best model can do.

What the eval measures ([`scripts/eval.ts`](scripts/eval.ts), scoring in [`scripts/lib/scoring.ts`](scripts/lib/scoring.ts)): field recall and precision, handwriting read exactly, how often the second reader disagrees, how many real and planted mistakes it catches and how many false alarms it raises, how many risky clauses, papers and deadlines the scan finds and how often it flags something without a reason, how many crosses land inside the printed box and how many answers within 2 mm of their line, reading grade, the time for each form, and what it would cost on the paid plan. Percentages are cut off, never rounded up, and a form that fails counts as all its fields missed.

Five made-up people with a fixed list of facts also go through a complete interview, in Spanish, Arabic, English, French and Chinese. The agent was improved by watching the first three. The other two were written after that and were never used to improve it.

The test set is [10 forms with 251 labelled fields](samples/README.md). Three are real US federal forms. The other seven were drawn for this project. Their phone photos and handwriting are **simulated**, which is easier than real life. The labels were written with an AI coding assistant. A person checked them on the pages before the final measurement, and [ten places were corrected](samples/README.md#how-the-labels-were-made).

### Where the ink lands

`npm run check:places` tests the line finder by itself, without AI. A fillable PDF stores the place of every field, so it brings the right answer along. The script takes five IRS forms with 17 pages, moves every place, the way a model gets it wrong, and lets the finder look for the printed line or box. A cross counts if it is inside its box, an answer if both ends stand within 2 mm of the line. Measured on 24 December 2026:

| Places moved by | Crosses before | after | Answers before | after |
| --- | --- | --- | --- | --- |
| up to 2 mm, each by itself | 886 of 918 | **918 of 918** | 1,905 of 1,968 | **1,942 of 1,968** |
| up to 4 mm, each by itself | 440 of 918 | **868 of 918** | 968 of 1,968 | **1,657 of 1,968** |
| up to 4 mm, drifting together | 448 of 918 | **871 of 918** | 1,052 of 1,968 | **1,746 of 1,968** |
| up to 8 mm, drifting together | 193 of 918 | **819 of 918** | 441 of 1,968 | **1,409 of 1,968** |

The finder was built with our own forms, and never tuned on these five. They were opened for the first time when its first version was finished, on 23 December. The next day we taught it about drift: a model is not off at random, and where one place is almost a row too low, its neighbours are too. With places drifting by up to 8 mm, the first version had reached 567 crosses and 1,138 answers. With places moved one by one, nothing changed by more than 2.

It can also do harm: of 656 places that were exactly right, it moved 6 to a wrong line.

## What the first real runs changed

We built the app against a script that plays the AI. Real models then made mistakes that the script never made. This is from development runs between 23 and 26 December 2026, not from the final measurement above:

| What happened | What we did |
| --- | --- |
| The second reader could see the first reader's answers and tended to agree. It caught 14 of 23 mistakes that we had planted on four pages | It now reads blind and the code compares. The same model caught 22 of the same 23 |
| On the Spanish Medicare form it objected to 16 correct fields, because it did not connect a heading for employers with the questions under it | Both readers follow the same rule about headings, and those objections are gone |
| The agent opened with a question that was already answered on the paper | It has to list the open questions first, and the app sends back any question that is not one of them |
| It skipped a question it had never asked | "I don't know" only counts for a question that was asked |
| It wrote whole sentences on the form, or left them in the person's language | The app notices and makes it record that answer once more |
| It tried to write down an employer and an address that nobody had mentioned | Nothing. The rule about quotes had already refused both |
| It read the Arabic number ٩٠٠ ٥٥ ٠١٢٣ from the wrong end | The digits did not match the quote, so the app had already refused. A trial on 26 December still found a gap: if a reader had called the space "text", nobody compared the digits. Now the code does |
| It made up to ten calls for a single answer | The app decides which tools may be used at each step. Most turns are now two calls |
| In a run on a phone, a stand-by model had read the page. Its places were up to 8 mm off, so answers were printed over the labels and crosses next to their boxes | The browser now finds the line or box itself. With that model's own readings of three pages, crosses inside their box went from 26 to 34 of 34, and answers on their line from 37 to 52 of 52 |
| It left "una vez al día" in Spanish on an English form, because it had changed the sentence a little and the check looked for the exact words | The check now compares single words |
| While we filmed the demo, it did so again. The app had made it look once more, and it sent the same words back | The app refuses an answer in which two such words are left. A name like "Una Noche" can stay |
| In that take, a corrected member number was printed over the handwriting that it corrects | The app no longer prints where one of the readers has seen writing. The answer sheet says that this one has to be done by hand |
| In the next take, a stand-by model had placed a few answers almost a whole row too low. "Spanish" was printed over the heading of the next section | The finder first works out how far off the model is in each part of the page, from all lines and boxes there together ([numbers above](#where-the-ink-lands)) |
| In the first take, a stand-by model also reported the footer of our own sample form as an order to the AI | The app only says so when the text names a machine or tells it to ignore something. In an alphabet other than Latin it cannot check that, and believes the reader |
| On the next day it wrote "losartán de 50 mg, once a day" on the English form. Only half of that is translated | In front of a number, one such word is enough for a refusal |
| A name in Arabic letters was refused, as it should be. Then the agent marked the question as skipped, and the name was missing | What the person has answered cannot be left out, and also not one question later. The agent has to spell the name in Latin letters, or ask how it is written |
| For "May 2020" it wrote down the first of May. The app refused a day that nobody had said, and then the agent left the question blank | The code keeps the part that was said, 05/2020. And a date that the person has given cannot be left out any more |
| Our list of secrets had the word PIN in it. Form 1040 asks for one, so the app would have treated the tax office like a scammer. The risk scan read that page twice and gave no warning, so only our own rule was wrong | A PIN alone is no reason for a warning. A code from a phone, a gift card or the password of a bank account is, and then the warning no longer waits for the small print |
| We read 216 groups of explanations and warnings before we stored them for the samples. One of them, for a French speaker, was in Spanish | The code now recognises the language of every explanation by its letters and small words ([`language.ts`](lib/text/language.ts)). A wrong one goes back to the model once, and after that the person gets it in English |
| Among the explanations for the samples, "employer" had become "master" in Urdu. In Tagalog, "widowed" had become "joke" | We threw these answers away and asked again. The code recognises a wrong language, but not a wrong word in the right one. Only native speakers can do that, and [none has read them yet](#limits) |
| In a take for the film, María López Rivera was only "López" on the form. One of her two last names was gone | If the word right after a name is nowhere on the form, the agent has to look again |
| It looked up another question instead of writing down the answer, and after that it could only reply. The answer was lost | It may still write the answer down after a look-up |
| At the end of an interview it told the person to sign "on the screen" | What comes after the last question is the same for everybody. So the app says it now, not the agent: check, print, and sign by hand |
| On a school form that a parent fills in for a child, the explanation said "the day you were born" | The explainer has to say whose answer it is. It also speaks to people formally now, in every language that knows the difference |

Some mistakes were our own. On 26 December we went through our rules once more and tried odd answers on them. "10-15" hours became 1015. A ZIP code such as 02139 lost its zero, because a reader had called that question a number. An amount from an Arabic keyboard lost its decimal point. And a name that was corrected on the last screen could jump back to the old one, if somebody went back and forth before the AI had answered. Each of these has a test now.

## Run it

You need Node 22 or newer. The commands under *Check it* that open a browser also need Google Chrome.

```bash
npm install
cp .env.example .env.local   # then put a free Gemini API key in .env.local
npm run dev                  # http://localhost:3000
```

To look around without a key, run `npm run practice`. A script plays the AI, only for the sample forms.

Get a free key at [aistudio.google.com/apikeys](https://aistudio.google.com/apikeys). Google asks for an age of at least 18. **Leave billing switched off in that Google project.** Then nothing can be charged: when the free requests of the day are used up, the app says so and stops.

To put it online, import the repository into [Vercel](https://vercel.com/new) and set `GEMINI_API_KEY` there.

**For use with real personal details**, switch on billing in the Google project and set `GEMINI_PAID=1`. Under [Google's terms](https://ai.google.dev/gemini-api/terms) it then no longer uses the content to improve its products. Set a budget at Google first. The last screen of the app shows what each form would cost.

### Check it

```bash
npm test                # unit tests: rules, schemas, PDF filling, API routes
npm run build
npm run check:bundle    # no key, SDK or prompt in the files a browser downloads
npm run check:places    # do crosses and answers land right on forms it has never seen? No key needed
npm run e2e             # whole journeys in Chrome in every language, with a script playing the AI
npm run eval            # measures the real models. Needs a key and uses free requests
```

For the same journeys in the engine that Safari and every iPhone use, run `npx playwright-core install webkit` once and then `npm run e2e -- --webkit`. The same works with `firefox`. One journey runs in a Chrome from which everything that browsers learned after spring 2023 has been taken away. That is as far back as the app is meant to work.

`npm run e2e` proves the plumbing, not the AI: its answers come from a script, and the app shows a *Test mode* label the whole time.

## Privacy

**The free demo is not private.** On the free plan, Google may use what is sent to improve its products, and people may read it. Its terms forbid sending personal details. So the app says this before anything is sent, asks people to confirm that their own form holds nothing private, and tells them to use made-up answers.

**Sent to Google:** the page pictures, the list of questions that was read from them, what you type in the interview, and the answers recorded so far. The app tells the API not to keep the conversation for later turns (`store: false`).

**Never sent anywhere:** the original file and the finished PDF. Pages are prepared, and the PDF is made, in your browser.

**Not stored by FormBridge:** your form, your answers, or anything else about you. There is no database and no account. The conversation lives in your browser tab. It travels to the server with each answer, signed so that it cannot be altered, and comes back. The tab also remembers the language you chose. Closing it deletes both. The server log has the size and time of each call, never any text. The only answers that may be stored are those for the sample forms, so that the demo is fast.

ID-like numbers are masked on screen until you ask to see them.

## Using it responsibly

- FormBridge explains what a question means. It does not say which answer is better, or whether you qualify for something. The interview agent is told to send such questions to the office or to a legal aid organisation.
- The risk scan can miss a clause, and no scam warning does not mean that a form is genuine. Read the small print yourself, or ask someone to read it with you.
- Compare the finished form with your paper before you sign. Two readers can make the same mistake.
- If you help someone else, let them see the pink list and decide for themselves.
- Do not use it to fill in forms about people who have not agreed to it.
- It is for adults. Google does not allow its AI service in apps aimed at people under 18.

## Limits

- At most 3 pages at a time, and one form at a time.
- The two readers are different models, but both come from Google, so they can still share a blind spot. The decoys show whether the second one is paying attention, not whether it is right.
- Digits that somebody has written over are such a blind spot. Of six on [three test photos](samples/README.md), both readers got three wrong without any doubt. We asked them to report corrected handwriting, but they did not notice it, so we left that out again. Compare every number with your paper, above all the ones you have corrected.
- The free plan allows a limited number of requests, and the app stops when they are used up. On 23 December 2026 Google named these limits for our project: 500 a day each for 3.1 and 3.5 Flash-Lite, 20 a day each for Helium, 3.8 Flash and 3.6 Flash, 15 a minute for 3.1 Flash-Lite and 5 a minute for Helium. An interview about 24 questions takes about 40 requests, so a public demo on this plan has room for roughly 20 such interviews a day. The nine sample forms open without any: their readings are stored, and in English, Spanish, Chinese, French, Hindi, Arabic, Bengali, Vietnamese, Portuguese, Korean and Russian the explanations and warnings too. Only the interview always asks the AI.
- On the free plan, visitors from the European Economic Area, Switzerland and the UK can only open the sample forms, whose readings are stored. For anything else the app would have to ask the AI, and Google's terms want the paid plan there. The app says so, and shows the way to the video.
- No native speaker has checked the other 14 languages yet. The buttons and notices were written with an AI coding tool. Other models then checked them, mostly by turning them back into English without seeing the original. That led to 76 corrections, such as a Korean headline that said "in plain language" instead of "in your language". It does not replace a person who speaks the language. The texts are in [`lib/i18n/text`](lib/i18n/text), one file for each language. The questions and explanations are written by the model while you use the app.
- Arabic, Hindi, Bengali, Thai, Chinese and similar scripts are printed as sharp pictures of text. They look right, but cannot be selected or searched in the PDF.
- Reading aloud depends on the voices of the device. The Windows laptop this was built on has English voices only, so there the button is missing in the other 14 languages.
- If the first reader gives no place for an answer, it goes on the answer sheet for you to copy by hand. An answer can also end up on the wrong line, so look at the printed page before you sign.
- It needs an internet connection, and a dense page takes a while to read.

## Built with

Next.js, React and TypeScript · Gemini Helium, 3.5 Flash-Lite and 3.1 Flash-Lite (further stand-bys: Gemini 4 Hydrogen, 3.8 Flash and 3.6 Flash) through the official Google Gen AI SDK · Zod · pdf-lib and pdf.js · Vitest, Playwright and axe for testing · the typefaces [Atkinson Hyperlegible Next](https://www.brailleinstitute.org/freefont/), made by the Braille Institute for people with low vision, and Noto Sans.

Everything in this repository was made during the hackathon, with Claude Code as the coding tool. The commit history shows the order. The code is under the [MIT licence](LICENSE). The federal forms in `samples` are in the public domain.
