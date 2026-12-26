# Text for Devpost

Copy the parts below into the submission form. Everything marked **TODO** has to be filled in or taken out first.

**Name:** FormBridge
**Tagline:** Paper forms, in your language. Photo in, filled form out, and nothing on it that you did not say.
**Track:** AI for Social Good
**Links:** repository https://github.com/fr-hydrocarbon/formbridge · live demo https://formbridge-tawny.vercel.app · video TODO

---

## In short

FormBridge helps people who struggle with paper forms to understand them and fill them in, in 15 languages. You take a photo, answer simple questions in your own language, and get the form back, filled in and ready to print.

- **Nothing gets on the form without the person's own words.** The AI can only write through a tool, and ordinary code rejects every answer that no quote from the person backs up.
- **Two different AI models read every page.** The second one never sees what the first one answered. Where they disagree, the person decides.
- **It reads what you agree to** and marks it before you sign. It also says when a form looks like a scam.
- **Measured, with every mistake in the open:** 249 of 251 questions found, 35 of 35 signatures, consent boxes and secrets left to the person, 70 of 70 facts right after five interviews, and 69 in each of the four runs before that.

**Try it in two minutes:** open the live demo, choose a language and take the sample *Credit union: corrected number*. Somebody wrote one digit over another, the two AI models did not read the same number, and you decide. Then start over with *Clinic: new patient*, tap *Read my form* and *Start the questions*. Answer "My name is Maria Lopez and I was born on 3/4/1988". The name lands on the paper. The date does not, because it can be two different days, so FormBridge asks which one you mean.

## The problem, and who has it

A clinic, a school or a benefits office hands you a paper form. If you read slowly, or are still learning the language of the form, that sheet of paper can decide whether you get care, a place at school or help with the rent.

28% of working-age adults in the United States scored at the lowest levels of literacy in 2023 (NCES). About 26 million people there speak English less than very well, and in a 2023 KFF survey 34% of adults with limited English said this had made it hard to fill out forms for a health care provider.

FormBridge is for them, and for the relatives, librarians and volunteers who help them.

Help with this usually comes in halves. A translation app can tell you what a form says, but it does not fill it in. A tool that fills it in quickly can make you agree to something that you never understood. FormBridge does both at once: you learn what you are signing, and nothing gets on the form that you did not say.

## What it does

Take a photo of a form and choose your language. FormBridge finds every question, explains it in plain words, and asks for your answers one at a time in your language. You see each answer land in its place on your own paper. It also reads the fine print and tells you what to stop at before you sign: having to pay, giving a permission, giving up a right. If a form wants a password, gift cards or money first, it warns you. At the end you get a PDF to print and sign, and a sheet in your language with what only you can do, what to bring and until when. Questions and explanations can be read aloud. It never submits anything.

## How it works

Five AI components, each with its own job, and code that does not take their word for it:

- **First reader, Gemini Helium.** Reads the page picture and returns strict JSON: every field with its type, options, position and existing handwriting. The code validates it and sends it back once with the exact errors if something is wrong.
- **Second reader, Gemini 3.5 Flash-Lite.** A different model reads the same page again. It gets the questions, but not the first reader's answers. A checker that sees the answer tends to agree with it: in our test it caught 14 of 23 mistakes that we had planted, and 22 of the same 23 once it had to read for itself. Ordinary code compares the two readings. We also hide *decoys* in its list, questions that are not on the page. If it accepts one, its approvals on that page do not count. Disagreements are never fixed silently: the person sees both readings and decides.
- **Interview agent, Gemini 3.1 Flash-Lite with tool use.** Asks for what is missing in the person's language. It can write on the form only through a tool, and the tool rejects any answer that is not backed by a quote from the person's own messages. It cannot skip a question it never asked, and it cannot use a date like 3/4/1988 until the person says which month they mean. The app decides at each step which tools it may use.
- **Explainer, Gemini 3.1 Flash-Lite.** One or two sentences for every question, in English and one of 14 other languages, in parallel calls, with a reading-grade check.
- **Risk scan, Gemini 3.5 Flash-Lite.** Reads what stands between the questions: what the person agrees to, pays, allows or gives up, requests for secrets or money, papers to bring and deadlines. Every flag quotes the page and gives a reason in plain words. The model only names what it sees. Code decides when that adds up to a scam warning, and the scan can never switch off a protection. If it fails, every screen and the printed sheet say that the fine print was not checked.

And one part without AI: a **line finder**. Models only know roughly where a place is on the page. So image processing in the browser finds the printed line or tick box near that place and writes along it, even on a tilted photo. It also knows that a model is not off at random: where one place is too low, its neighbours are too. So it first works out that drift from everything printed around it. We tested it on 17 pages of IRS forms that it was not built with, with places drifting by up to 8 mm. Crosses inside their box went from 193 to 819 of 918, and answers on their line from 441 to 1,409 of 1,968.

Signatures, consent boxes, passwords, one-time codes and gift card numbers are blocked in code, whatever a form or a model says. Text on a form is always treated as data. One of our test forms is a scam that tries to give the AI orders, and the app shows that text to the person.

Everything runs on free models. Each job has a stand-by model that takes over when the first choice is busy, stuck or used up for the day, and the two readers never share a model.

Page pictures are prepared in the browser, and the finished PDF is made on the person's device. The server stores nothing: the signed conversation travels with each request. The free demo is not private, because Google may use what is sent to it. So the app says that first, and asks for made-up answers. For real use, one setting moves it to the paid plan, where Google does not use the content for its products.

Built with Next.js, React, TypeScript, the Google Gen AI SDK, Zod, pdf-lib and pdf.js.

## Results

Measured on 10 forms with 251 labelled fields: clean scans, phone photos, PDFs with tables, handwriting, and forms in Spanish and Arabic. Three are real US federal forms.

- Questions found: **249 of 251**. The other two were found as well, but worded differently from our labels, and we count that as a miss.
- Signatures, consent boxes and secrets that the app left to the person: **35 of 35**
- Handwriting read exactly: **14 of 14** entries
- Facts that ended up right on the form after five full interviews: **70 of 70** with the final rules, and **69 of 70** in each of the four runs before. With the two people the agent had never been tuned on: **33 of 34** in the first run, then 34 of 34 four times
- Clauses to stop at before signing that the risk scan found: **23 of 23**, without a false alarm. On the seven forms it had never been tuned on: **10 of 10**. The scam warning came up on the scam form and on none of the nine honest ones
- Mistakes we planted that the second reader caught: **56 of 60**, and all 22 questions that do not exist
- The first reader's own nine small mistakes, such as listing a space that is for the office: the second reader caught **none** of them
- Half of the forms were read within **49 seconds**, the slowest took 187, on the free plan while Google's service was busy. On the paid plan, reading, explaining and scanning a typical form would cost about **3.9 cents**

The first full run refused one of the ten forms, a photo that lies on its side. We found the reason, corrected it and read that form again. The reports of both runs are in the repository, with everything that went wrong. The phone photos and the handwriting in the test set are simulated, so expect real life to be harder.

## Impact

For the person: they can read in their own language what they are agreeing to before they sign, and they hand in a form that the office can read. For helpers: one volunteer can support people in languages they do not speak, because every explanation is also in English.

What we cannot claim yet: nobody who struggles with forms in daily life has tried it. That is the next step.

## What we built during the hackathon

Everything in the repository, from an empty folder: the five AI components and their checks, the line finder, the interface in 15 languages, the PDF writer, 10 sample forms with ground truth, an evaluation script, a unit test suite and browser tests that go through the whole app. The commit history shows it step by step. The idea came from an AI assistant, and we used Claude Code as a coding tool. Frameworks, libraries and fonts are listed in the README.

## What was hard

- **Zero budget.** We had built for a paid AI first and had to move to free models. That went quickly, because the rules about quotes, dates and signatures are ordinary code and not requests to a model. The free plan did bring limits of its own, on requests, on privacy and on countries, and the app now handles all three openly.
- **Real models are not like a script.** With a script playing the AI, everything worked. In its first real interviews the agent opened with a question that was already answered, skipped one it had never asked, and tried to write down an employer nobody had mentioned. We stopped asking the model to behave and moved these rules into code. The README lists what went wrong and what we did about it.
- **Ink has to land on the line.** In our first run on a phone, a stand-by model had read the page, and answers were printed over the labels. A better prompt does not fix that. Looking for the printed line in the picture does.
- **A checker that agrees with everything looks the same as a perfect one.** That is why we plant decoys and mistakes, and why the second reader never sees the first one's answers.
- **Tests pass, and then you watch the film.** Every test was green when we filmed the demo with the real AI. Over three days, the takes still showed six mistakes: an answer printed over handwriting, another one over the next heading, a sentence left in Spanish on an English form, a harmless footer reported as an order to the AI, "López" without her second last name, and the advice to sign "on the screen". Each of them now has its own rule in the code.
- **Two readers can still be wrong together.** Where somebody had corrected a digit by writing over it, both readers read three of six wrong, without any doubt. We asked them to report such places, and they did not notice them. So the app shows everything it took from the paper, and asks you to compare. The film shows the better case: one reader leaves the corrected digit out, and the other one reads the digit below it. Both are wrong, but not in the same way, so the app asks.
- **We do not speak 15 languages.** Before we stored the explanations for our samples, we read them. The warnings for one French speaker had come back in Spanish. In Urdu or Thai we might never have noticed. So the code now recognises the language of every explanation by its letters and small words, and sends it back if it is the wrong one.
- **Dates.** The same digits are two different birthdays, depending on where you grew up.
- **Not everything with digits is a number.** Sometimes a reader calls a ZIP code field a number, and then the app tidied 02139 up to 2139. For anybody in Massachusetts or New Jersey, that would have been a wrong address. No test had seen it. We found it the day before the deadline, when we tried odd answers on our own rules.

## What is next

- Native speakers who check all 15 languages
- Tests with real photos, real handwriting and people who really struggle with forms
- Voices for reading aloud in languages that a device has no voice for
