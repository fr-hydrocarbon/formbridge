# Text for Devpost

Copy the parts below into the submission form. Everything marked **TODO** has to be filled in or taken out first.

**Name:** FormBridge
**Tagline:** Paper forms, in your language. Photo in, filled form out, and nothing on it that you did not say.
**Track:** AI for Social Good
**Links:** repository TODO · live demo TODO · video TODO

---

## The problem, and who has it

A clinic, a school or a benefits office hands you a paper form. If you read slowly, or are still learning the language of the form, that sheet of paper can decide whether you get care, a place at school or help with the rent.

28% of working-age adults in the United States scored at the lowest levels of literacy in 2023 (NCES). About 26 million people there speak English less than very well, and in a 2023 KFF survey 34% of adults with limited English said this had made it hard to fill out forms for a health care provider.

FormBridge is for them, and for the relatives, librarians and volunteers who help them.

**TODO: one or two sentences in your own words about why you chose this problem.**

## What it does

Take a photo of a form and choose your language. FormBridge finds every question, explains it in plain words, and asks for your answers one at a time in your language. You see each answer land in its place on your own paper. At the end you get a PDF to print and sign, and a sheet in your language that lists what only you can do. It never submits anything.

## How it works

Four AI components, each with its own job, and code that does not take their word for it:

- **First reader, Claude Opus 5.6.** Reads the page picture and returns strict JSON: every field with its type, options, position and existing handwriting. The code validates it and sends it back once with the exact errors if something is wrong.
- **Second reader, Claude Opus 5.6.** A separate call that checks the first one against the page and says agree, disagree or unreadable. We hide *decoy fields* in its list, questions that are not on the page. If it approves one, its approvals on that page do not count. Disagreements are never fixed silently: the person sees both readings and decides.
- **Interview agent, Claude Sonnet 5.6 with tool use.** Asks for what is missing in the person's language. It can write on the form only through a tool, and the tool rejects any answer that is not backed by a quote from the person's own messages. It also refuses a date like 3/4/1988 until the person says which month they mean.
- **Explainer, Claude Sonnet 5.6.** One or two sentences for every question, in English and one of 14 other languages, in parallel calls, with a reading-grade check.

Signatures, consent boxes, passwords, one-time codes and gift card numbers are blocked in code, whatever a form or a model says. Text on a form is always treated as data. One of our test forms is a scam that tries to give the AI orders, and the app shows that text to the person.

Page pictures are prepared in the browser at exactly the size Claude works at, so the positions it returns can be printed on. The finished PDF is made on the person's device. The server stores nothing: the signed conversation travels with each request.

Built with Next.js, React, TypeScript, the Anthropic SDK, Zod, pdf-lib and pdf.js.

## Results

Measured on 10 forms with 251 labelled fields: clean scans, phone photos, PDFs with tables, handwriting, and forms in Spanish and Arabic. Three are real US federal forms.

- Field recall: **TODO**
- Handwriting read exactly: **TODO**
- First-reader mistakes that the second reader caught: **TODO**
- Facts that ended up right after a full interview: **TODO**
- Time and cost for a typical form: **TODO**

The README lists everything that went wrong. The phone photos and the handwriting in the test set are simulated, so expect real life to be harder.

## Impact

For the person: they understand what they are agreeing to before they sign, and the form is right the first time. For helpers: one volunteer can support people in languages they do not speak, because every explanation is also in English.

**TODO: if anyone outside the team has tried it, say who (role, not name) and what happened. If not, leave this out.**

## What we built during the hackathon

Everything in the repository, from an empty folder: the four AI components and their checks, the interface in English and Spanish, the PDF writer, 10 sample forms with ground truth, an evaluation script, a unit test suite and browser tests that go through the whole app. The commit history shows it step by step. We used Claude Code as a coding tool. Frameworks, libraries and fonts are listed in the README.

## What was hard

- **Boxes that did not line up.** Claude has two image limits, and a full page reaches the less obvious one first. A picture over the limit is shrunk without a word, and every position is off. We now size pages to the exact pixel and ask the API to fail loudly.
- **A checker that agrees with everything looks the same as a perfect one.** That is why we plant decoys.
- **Dates.** The same digits are two different birthdays, depending on where you grew up.

## What is next

- Buttons in all 15 languages, checked by native speakers
- Tests with real photos, real handwriting and people who really struggle with forms
- A scan for risky clauses, explanations read aloud, and a list of documents to bring
