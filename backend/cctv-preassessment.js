'use strict';

const SLUG = 'cctv-operator';
const COURSE = { id: 'CRS-CCTV-001', en: 'CCTV Operator Course', ar: 'دورة مشغّل كاميرات المراقبة' };
const enabled = () => process.env.SI_CCTV_INTAKE_ENABLED === 'true';
const questions = [
  {
    "id": "q1",
    "prompt": {
      "ar": "ما أول ما يراجعه المشغّل عند استلام الوردية؟",
      "en": "What should an operator review first at handover?"
    },
    "choices": [
      {
        "ar": "الحالات المفتوحة وأولويات المراقبة",
        "en": "Open cases and monitoring priorities"
      },
      {
        "ar": "ترتيب النوافذ حسب اللون",
        "en": "The window colour order"
      },
      {
        "ar": "تسجيلات الوردية كاملة",
        "en": "All footage from the previous shift"
      }
    ],
    "answer": 0
  },
  {
    "id": "q2",
    "prompt": {
      "ar": "أي مشهد يساعد في تحديد امتداد ازدحام عند المدخل؟",
      "en": "Which view helps you establish how far an entrance queue extends?"
    },
    "choices": [
      {
        "ar": "لقطة للباب وحده",
        "en": "A view of the door alone"
      },
      {
        "ar": "مشهد واسع يظهر الطابور والممر",
        "en": "A wide view showing the queue and walkway"
      },
      {
        "ar": "لقطة لوجه أحد الزوار",
        "en": "A close-up of a visitor"
      }
    ],
    "answer": 1
  },
  {
    "id": "q3",
    "prompt": {
      "ar": "أي معلومة تذكرها عند حجب جزء من المشهد؟",
      "en": "What should you report when part of the scene is obscured?"
    },
    "choices": [
      {
        "ar": "سبب الواقعة المفترض",
        "en": "The presumed cause"
      },
      {
        "ar": "أن المنطقة آمنة",
        "en": "That the area is safe"
      },
      {
        "ar": "حدود ما تستطيع رؤيته",
        "en": "The limits of what you can see"
      }
    ],
    "answer": 2
  },
  {
    "id": "q4",
    "prompt": {
      "ar": "متى يكون التسجيل أنسب من البث المباشر؟",
      "en": "When is playback more appropriate than live view?"
    },
    "choices": [
      {
        "ar": "عند مراجعة واقعة حدثت قبل دقائق",
        "en": "When reviewing something that happened minutes ago"
      },
      {
        "ar": "عند متابعة حالة جارية لحظة بلحظة",
        "en": "When monitoring a current event in real time"
      },
      {
        "ar": "عند اختبار راحة الجلوس",
        "en": "When checking seating comfort"
      }
    ],
    "answer": 0
  },
  {
    "id": "q5",
    "prompt": {
      "ar": "لمن يُرسل طلب الحصول على تسجيل؟",
      "en": "Where should a request for footage be directed?"
    },
    "choices": [
      {
        "ar": "إلى أي زميل لديه الشاشة",
        "en": "To any colleague with a display"
      },
      {
        "ar": "إلى الجهة المخوّلة وفق الإجراء",
        "en": "To the authorised party under the procedure"
      },
      {
        "ar": "إلى مقدم الطلب عبر الهاتف الشخصي",
        "en": "To the requester via a personal phone"
      }
    ],
    "answer": 1
  },
  {
    "id": "q6",
    "prompt": {
      "ar": "إذا تعارضت حالة سلامة عاجلة مع جولة روتينية، ماذا تقدّم؟",
      "en": "If an urgent safety incident conflicts with a routine sweep, what takes priority?"
    },
    "choices": [
      {
        "ar": "المشهد الذي يحمل أقل رقم",
        "en": "The view with the lowest number"
      },
      {
        "ar": "الجولة الروتينية حتى نهايتها",
        "en": "The routine sweep until it ends"
      },
      {
        "ar": "الحالة العاجلة وفق خطة الموقع",
        "en": "The urgent incident under the site plan"
      }
    ],
    "answer": 2
  },
  {
    "id": "q7",
    "prompt": {
      "ar": "ما الوضع الملائم لشاشة العمل الرئيسية؟",
      "en": "Where should the main workstation monitor be positioned?"
    },
    "choices": [
      {
        "ar": "أمام المشغّل على ارتفاع مريح",
        "en": "Directly in front of the operator at a comfortable height"
      },
      {
        "ar": "خلف المشغّل",
        "en": "Behind the operator"
      },
      {
        "ar": "عالياً بحيث ينظر المشغّل لأعلى باستمرار",
        "en": "High enough to require constant upward viewing"
      }
    ],
    "answer": 0
  },
  {
    "id": "q8",
    "prompt": {
      "ar": "ما الاستجابة المناسبة لانقطاع مشهد مطلوب؟",
      "en": "What is the appropriate response when a required feed drops out?"
    },
    "choices": [
      {
        "ar": "افتراض أن المنطقة خالية",
        "en": "Assume the area is empty"
      },
      {
        "ar": "توثيق الانقطاع وإبلاغ المسؤول",
        "en": "Record the loss of coverage and report it"
      },
      {
        "ar": "تغيير زاوية كاميرا أخرى دون تفويض",
        "en": "Change another camera’s angle without authority"
      }
    ],
    "answer": 1
  },
  {
    "id": "q9",
    "prompt": {
      "ar": "ما الذي يساعد الزميل في متابعة بلاغ مفتوح؟",
      "en": "What helps the next operator follow up on an open report?"
    },
    "choices": [
      {
        "ar": "قائمة بأسماء جميع المشغّلين",
        "en": "A list of all operators"
      },
      {
        "ar": "عدد شاشات الغرفة",
        "en": "The number of displays"
      },
      {
        "ar": "آخر إجراء واسم الجهة المسؤولة عن الخطوة التالية",
        "en": "The latest action and the party responsible for the next step"
      }
    ],
    "answer": 2
  },
  {
    "id": "q10",
    "prompt": {
      "ar": "ماذا تفعل قبل مغادرة محطة المراقبة للاستراحة؟",
      "en": "What should you do before leaving the monitoring station for a break?"
    },
    "choices": [
      {
        "ar": "تتفق على تغطية المشاهد المسندة إليك",
        "en": "Arrange coverage for your assigned views"
      },
      {
        "ar": "تترك الشاشات دون متابعة",
        "en": "Leave the screens unmonitored"
      },
      {
        "ar": "تغلق سجل الحالات المفتوحة",
        "en": "Close the open-case log"
      }
    ],
    "answer": 0
  }
];

function publicQuestions() {
  return questions.map(({ id, prompt, choices }) => ({ id, prompt, choices }));
}

function grade(answers) {
  if (!answers || typeof answers !== 'object' || Array.isArray(answers) ||
      Object.keys(answers).length !== questions.length) return null;
  let score = 0;
  for (const { id, choices, answer } of questions) {
    if (!Object.hasOwn(answers, id) || !Number.isInteger(answers[id]) ||
        answers[id] < 0 || answers[id] >= choices.length) return null;
    if (answers[id] === answer) score++;
  }
  return score;
}

module.exports = { SLUG, COURSE, enabled, publicQuestions, grade };
