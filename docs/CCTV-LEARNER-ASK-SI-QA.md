# Ask SI on the isolated learner view

Ask SI shows inside the open CCTV lesson when the learner view is used. The backend only serves the pinned lesson if it is open or already completed for that synthetic enrollment. It forwards no question to a third party, does not record questions, and uses only the lesson title and reviewed explanatory sections for citations. It never queries the assessment bank or exercise-answer fields. The learner view hides the helper while its graded form is open. The helper refuses requests for exam answers and identifying information, and asks the learner to rephrase if unsupported.

Arabic/English lesson references and tested colloquial summary phrasings work without browser translation. This is reviewed retrieval, not free-form generation, universal language coverage or individual-site procedure. The current public simulator facts are distinguished from the older mobile file; current playback controls do not record or import footage.

The new endpoint is off unless `SI_CCTV_QA_LEARNER_ASK=true` together with the existing isolated learner session flags and imported revision. To include these checks in the loopback smoke, set `SI_QA_LOCAL_EXPECT_ASK=true`. The code is not deployed, and no physical mobile browser or hosted isolated test has been performed.
