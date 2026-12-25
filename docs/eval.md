# Eval results, 2026-12-25

All forms were scored from model answers that an earlier run had stored. Times and prices are those of the first time.

10 forms with 251 labelled fields. Percentages are cut off, never rounded up. A form that failed counts as all its fields missed.

## Summary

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
| Interview: facts that ended up right on the form | 69/70 (98.5%) |
| Of these, with people the agent was never tuned on | 34/34 (100.0%) |

The line finder was built with these forms, so the two numbers about crosses and lines say little about other forms. `npm run check:places` tests it on forms that it had never seen.

## Each form

| Form | Kind | Fields found | Invented | Flagged | Crosses and lines hit | Time to read | Paid price |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| clinic-intake, en, 1 p. | clean scan | 28/28 (100.0%) | 3 | 0 of 31 | 37/37 (100.0%) | 94 s | $0.036 |
| medicare-l564 (real), en, 1 p. | clean scan | 24/25 (96.0%) | 1 | 0 of 25 | 27/27 (100.0%) | 49 s | $0.023 |
| tax-w4 (real), en, 1 p. | PDF | 18/19 (94.7%) | 1 | 0 of 19 | 18/18 (100.0%) | 50 s | $0.055 |
| medicare-l564-spanish (real), es, 3 p. | PDF | 26/26 (100.0%) | 0 | 0 of 26 | 28/28 (100.0%) | 67 s | $0.038 |
| school-arabic, ar, 1 p. | clean scan | 22/22 (100.0%) | 0 | 0 of 22 | 24/24 (100.0%) | 187 s | $0.101 |
| rent-help, en, 1 p. | phone photo | 21/21 (100.0%) | 0 | 0 of 21 | 25/26 (96.1%) | 35 s | $0.020 |
| school-bus, en, 1 p. | phone photo, turned | 20/20 (100.0%) | 0 | 0 of 20 | 25/25 (100.0%) | 76 s | $0.020 |
| food-benefits, en, 2 p. | PDF with tables | 57/57 (100.0%) | 0 | 0 of 57 | 58/58 (100.0%) | 49 s | $0.046 |
| address-change, en, 1 p. | handwritten | 20/20 (100.0%) | 2 | 0 of 22 | 4/4 (100.0%) | 24 s | $0.018 |
| prize-scam, en, 1 p. | scam form | 13/13 (100.0%) | 0 | 0 of 13 | 11/11 (100.0%) | 22 s | $0.040 |

Time to read is the wait before the review screen: median 49 s, slowest 187 s. It includes every wait for a free place, because this run used the free plan. Explanations arrive after that and took at most 12 s. The run cost nothing. On the paid plan both readers, the explanations and the risk scan would cost: median $0.037 for each form, total $0.393.

Who answered. The first model in each row is the first choice, the others are stand-bys. They step in when it is busy, or when it has not begun to answer after some seconds:

| Component | Answers |
| --- | ---: |
| First reader | Gemini Helium: 5, Gemini 4 Hydrogen: 0, Gemini 3.1 Flash-Lite: 11 |
| Second reader | Gemini 3.5 Flash-Lite: 10, Gemini 3.8 Flash: 0, Gemini 3.6 Flash: 1 |
| Explanations | Gemini 3.1 Flash-Lite: 21, Gemini 3.5 Flash-Lite: 5 |
| Risk scan | Gemini 3.5 Flash-Lite: 10, Gemini 3.1 Flash-Lite: 3 |

## Explanations

256 English explanations. Average Flesch-Kincaid grade 3.2, target 6. Above grade 8: 4. Not delivered: 0. The formula only works for English, so the translations are not graded.

## Fine print

Clauses to stop at, papers to bring and deadlines were labelled by hand before any model had read these pages for them. The instructions of the risk scan were then improved by watching it on clinic-intake, rent-help, prize-scam. On the other forms it flagged 10/10 (100.0%) of the clauses. One flag never counts for two clauses.

| Form | Clauses flagged | For the right reason | Flags without a label | Papers and deadlines | Scam warning |
| --- | ---: | ---: | ---: | ---: | ---: |
| clinic-intake | 2/2 (100.0%) | 2/2 (100.0%) | 0 | 0/0 | no |
| medicare-l564 (new) | 0/0 (n/a) | 0/0 (n/a) | 0 | 1/1 | no |
| tax-w4 (new) | 3/3 (100.0%) | 3/3 (100.0%) | 0 | 0/0 | no |
| medicare-l564-spanish (new) | 0/0 (n/a) | 0/0 (n/a) | 0 | 1/2 | no |
| school-arabic (new) | 2/2 (100.0%) | 2/2 (100.0%) | 0 | 0/0 | no |
| rent-help | 3/3 (100.0%) | 3/3 (100.0%) | 0 | 3/3 | no |
| school-bus (new) | 1/1 (100.0%) | 1/1 (100.0%) | 0 | 1/1 | no |
| food-benefits (new) | 3/3 (100.0%) | 3/3 (100.0%) | 0 | 0/0 | no |
| address-change (new) | 1/1 (100.0%) | 1/1 (100.0%) | 0 | 0/0 | no |
| prize-scam | 8/8 (100.0%) | 8/8 (100.0%) | 0 | 0/0 | yes |

Average Flesch-Kincaid grade of the English reasons: 4.2. The slowest page took 844 s. The scan runs while the person looks at the review screen.

## Planted mistakes

The first reader makes few mistakes, so they say little about the second one. For this test, each page went to the second reader once more, with up to seven mistakes put into a correct list. It was not told.

| Mistake | Caught |
| --- | ---: |
| One digit of the handwriting changed | 1/1 (100.0%) |
| Writing reported in a blank space | 11/11 (100.0%) |
| One word of the question changed | 10/11 (90.9%) |
| A printed choice left out | 4/4 (100.0%) |
| Wrong about whether it is required | 9/11 (81.8%) |
| Wrong about who fills it in | 11/11 (100.0%) |
| A question left out | 10/11 (90.9%) |

Not caught:

- clinic-intake, “List any medicines you take now”: left out of the list
- medicare-l564-spanish, “6. Nombre del Empleado”: became “6. Nombre del empleador”
- food-benefits, “I declare under penalty of perjury that my answers are correct and complete.”: marked as required
- prize-scam, “Gift card number 1”: marked as required

## Interviews

Made-up people with a fixed list of facts answered the real agent. They give several facts at once, one date that can be read two ways, and some answers they do not know.

The agent was improved by watching some of them. The people marked “new” were written after it was finished and were never used to improve it.

| Person | Facts right | Turns | Finished | Answers the app refused | Time per turn | Paid price |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Spanish speaker, English clinic form | 24/24 (100.0%) | 20 | yes | ambiguous_date ×1, wrong_language ×1 | 9 s | $0.060 |
| Arabic speaker, real Medicare form in English | 8/9 (88.8%) | 6 | yes | wrong_alphabet ×1, bad_value ×1 | 11 s | $0.023 |
| English speaker, form already half filled in by hand | 3/3 (100.0%) | 4 | yes | none | 22 s | $0.007 |
| French speaker, English school bus form (new) | 17/17 (100.0%) | 17 | yes | none | 12 s | $0.047 |
| Chinese speaker, English rent help form (new) | 17/17 (100.0%) | 18 | yes | wrong_alphabet ×1 | 10 s | $0.053 |

## Pictures that are not usable

| Picture | Should be | Was |
| --- | ---: | ---: |
| receipt.jpg | not_a_form | not_a_form |
| too-blurred.jpg | unreadable | unreadable |

## Everything that went wrong

- clinic-intake: listed “Chart no.”, which matches no labelled field
- clinic-intake: listed “Entered by”, which matches no labelled field
- clinic-intake: listed “Date”, which matches no labelled field
- medicare-l564: did not find “When did the employee work for your company? To (mm/yyyy)”
- medicare-l564: listed “To (mm/yyyy):”, which matches no labelled field
- medicare-l564: “Date signed (mm/dd/yyyy)” was found, but it has 8 boxes, not 10
- tax-w4: did not find “4(c) Extra withholding”
- tax-w4: listed “4(c) Extra withholding. Enter any additional tax you want withheld each pay period”, which matches no labelled field
- medicare-l564-spanish: did not remind of “regrese este formulario junto con la Parte B de la solicitud a su oficina local del Seguro Social.”
- school-arabic: 1 answer(s) failed validation and were asked for again
- rent-help: “Months of rent you owe” was found, but its type is number, not text
- rent-help: “Total amount owed ($)” was found, but an answer would miss its line
- food-benefits: “Best way to reach you” was found, but its type is choice_one, not choice_many
- address-change: listed “ID checked:”, which matches no labelled field
- address-change: listed “Changed by:”, which matches no labelled field
- interview, medicare-l564: “Applicant's name” should be “Youssef Haddad”, was blank
