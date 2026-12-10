export type DetectedLanguage =
  | 'english'
  | 'hinglish'
  | 'hindi'
  | 'kannada'
  | 'tamil'
  | 'telugu'
  | 'other';

export interface LanguageDetectionResult {
  language: DetectedLanguage;
  script: 'latin' | 'devanagari' | 'kannada' | 'tamil' | 'telugu' | 'other';
  confidence: number;
  instruction: string;
}

const HINGLISH_GRAMMAR_WORDS = new Set([
  'bhaiya',
  'bhai',
  'didi',
  'yaar',
  'mujhe',
  'humko',
  'tumhe',
  'aur',
  'dena',
  'dedo',
  'dijiye',
  'lijiye',
  'kijiye',
  'do',
  'ek',
  'teen',
  'char',
  'paanch',
  'che',
  'saat',
  'aath',
  'nau',
  'das',
  'chahiye',
  'woh',
  'wala',
  'wali',
  'wale',
  'pichli',
  'pichhli',
  'baar',
  'liya',
  'liye',
  'tha',
  'thi',
  'the',
  'kar',
  'karo',
  'kardo',
  'karna',
  'haan',
  'han',
  'nahi',
  'nhi',
  'na',
  'kitna',
  'kitne',
  'hua',
  'hui',
  'hue',
  'bhej',
  'bhejo',
  'daal',
  'dal',
  'daalo',
  'rakh',
  'rakho',
  'hatao',
  'nikalo',
  'jodo',
  'badhao',
  'kya',
  'hai',
  'hain',
  'ho',
  'mera',
  'meri',
  'mere',
  'aapka',
  'aapki',
  'khatam',
  'gaya',
  'gayi',
  'kal',
  'aaj',
  'jaisa',
  'jaise',
  'bhi',
  'toh',
  'se',
  'ko',
  'ka',
  'ki',
  'ke',
  'mein',
  'pe',
  'par',
  'batao',
  'bataiye',
  'lena',
  'lelo',
  'chhota',
  'bada',
  'aadha',
  'kilo',
  'doodh',
  'namak',
  'chawal',
  'atta',
  'aata',
  'sabun',
  'tel',
  'bana',
  'banao',
  'banaye',
  'milega',
  'milegi',
  'acha',
  'accha',
  'theek',
  'thik',
]);

const NEUTRAL_CONFIRMATION_WORDS = new Set([
  'yes',
  'no',
  'ok',
  'okay',
  'confirm',
  'confirmed',
  'proceed',
  'done',
  'thanks',
  'thank',
  'you',
  'ji',
]);

const ENGLISH_GRAMMAR_WORDS = new Set([
  'i',
  'need',
  'want',
  'give',
  'me',
  'please',
  'can',
  'you',
  'get',
  'two',
  'one',
  'three',
  'four',
  'five',
  'the',
  'and',
  'of',
  'with',
  'for',
  'is',
  'are',
  'it',
  'this',
  'that',
  'have',
  'any',
  'available',
  'price',
  'total',
  'bill',
  'order',
  'confirm',
  'cancel',
  'remove',
  'add',
  'change',
  'last',
  'time',
  'bought',
  'from',
  'yes',
  'no',
  'ok',
  'okay',
  'thanks',
  'thank',
  'hello',
  'hi',
  'packets',
  'packet',
  'litre',
  'milk',
  'biscuit',
  'biscuits',
]);

function buildLanguageInstruction(
  language: DetectedLanguage,
  script: LanguageDetectionResult['script'],
): string {
  switch (language) {
    case 'english':
      return 'Customer is speaking ENGLISH (Latin script). You MUST reply in natural, clear ENGLISH only. Do NOT use Hinglish, Hindi words, or Hindi phrases (never say "ji", "dena", "aapka", "kar do", etc.).';
    case 'hinglish':
      return 'Customer is speaking HINGLISH (Romanized Hindi + English). Reply in natural, conversational HINGLISH matching their code-switching level.';
    case 'hindi':
      return 'Customer is writing in HINDI (Devanagari script). You MUST reply in natural HINDI using Devanagari script (product brand names like Maggi/Bourbon may stay readable). Do NOT reply in English-only or Romanized Hinglish.';
    case 'kannada':
      return 'Customer is writing in KANNADA (Kannada script). Reply in natural KANNADA using Kannada script. Keep product names and ₹ prices clear.';
    case 'tamil':
      return 'Customer is writing in TAMIL. Reply in natural TAMIL script.';
    case 'telugu':
      return 'Customer is writing in TELUGU. Reply in natural TELUGU script.';
    default:
      return `Respond in the exact same language and ${script} script used by the customer.`;
  }
}

export function detectCustomerLanguage(
  text: string,
  previousLanguage?: DetectedLanguage,
): LanguageDetectionResult {
  const trimmed = text.trim();

  // Check Indic scripts first
  const devanagariCount = (trimmed.match(/[\u0900-\u097F]/g) ?? []).length;
  const kannadaCount = (trimmed.match(/[\u0C80-\u0CFF]/g) ?? []).length;
  const tamilCount = (trimmed.match(/[\u0B80-\u0BFF]/g) ?? []).length;
  const teluguCount = (trimmed.match(/[\u0C00-\u0C7F]/g) ?? []).length;

  if (kannadaCount >= 2) {
    return {
      language: 'kannada',
      script: 'kannada',
      confidence: 0.98,
      instruction: buildLanguageInstruction('kannada', 'kannada'),
    };
  }
  if (devanagariCount >= 2) {
    return {
      language: 'hindi',
      script: 'devanagari',
      confidence: 0.98,
      instruction: buildLanguageInstruction('hindi', 'devanagari'),
    };
  }
  if (tamilCount >= 2) {
    return {
      language: 'tamil',
      script: 'tamil',
      confidence: 0.95,
      instruction: buildLanguageInstruction('tamil', 'tamil'),
    };
  }
  if (teluguCount >= 2) {
    return {
      language: 'telugu',
      script: 'telugu',
      confidence: 0.95,
      instruction: buildLanguageInstruction('telugu', 'telugu'),
    };
  }

  // Latin script analysis: English vs Hinglish
  const words = trimmed
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  if (words.length === 0 && previousLanguage) {
    return {
      language: previousLanguage,
      script:
        previousLanguage === 'hindi'
          ? 'devanagari'
          : previousLanguage === 'kannada'
            ? 'kannada'
            : 'latin',
      confidence: 0.6,
      instruction: buildLanguageInstruction(
        previousLanguage,
        previousLanguage === 'hindi'
          ? 'devanagari'
          : previousLanguage === 'kannada'
            ? 'kannada'
            : 'latin',
      ),
    };
  }

  // Short neutral confirmations ("yes", "ok", "confirm", "2") preserve previous conversation language
  const nonNumericWords = words.filter((w) => !/^\d+$/.test(w));
  if (
    previousLanguage &&
    nonNumericWords.length > 0 &&
    nonNumericWords.length <= 3 &&
    nonNumericWords.every((w) => NEUTRAL_CONFIRMATION_WORDS.has(w))
  ) {
    const prevScript =
      previousLanguage === 'hindi'
        ? 'devanagari'
        : previousLanguage === 'kannada'
          ? 'kannada'
          : 'latin';
    return {
      language: previousLanguage,
      script: prevScript,
      confidence: 0.85,
      instruction: buildLanguageInstruction(previousLanguage, prevScript),
    };
  }

  let hinglishHits = 0;
  let englishHits = 0;

  for (const w of words) {
    if (HINGLISH_GRAMMAR_WORDS.has(w)) hinglishHits += 1;
    if (ENGLISH_GRAMMAR_WORDS.has(w)) englishHits += 1;
  }

  // Honorific "bhaiya" alone in an English sentence should NOT force Hinglish
  // Also require hinglishHits to outweigh englishHits when multiple English words are present
  if (
    (hinglishHits >= 2 && hinglishHits >= englishHits) ||
    (hinglishHits === 1 && englishHits === 0 && words.length <= 4)
  ) {
    return {
      language: 'hinglish',
      script: 'latin',
      confidence: Math.min(0.98, 0.65 + hinglishHits * 0.08),
      instruction: buildLanguageInstruction('hinglish', 'latin'),
    };
  }

  if (englishHits >= 1 || words.length > 0) {
    return {
      language: 'english',
      script: 'latin',
      confidence: Math.min(0.98, 0.7 + englishHits * 0.05),
      instruction: buildLanguageInstruction('english', 'latin'),
    };
  }

  const fallbackLang = previousLanguage ?? 'english';
  return {
    language: fallbackLang,
    script: 'latin',
    confidence: 0.5,
    instruction: buildLanguageInstruction(fallbackLang, 'latin'),
  };
}

export function getAgentFallbackText(
  language: DetectedLanguage,
  kind: 'empty_reply' | 'error',
): string {
  if (kind === 'empty_reply') {
    switch (language) {
      case 'english':
        return 'Sorry about the brief delay! Could you please repeat your order in a short message?';
      case 'hindi':
        return 'माफ़ कीजिए, नेटवर्क थोड़ा धीमा लग रहा है। कृपया अपना ऑर्डर फिर से संक्षेप में बताएं?';
      case 'kannada':
        return 'ಕ್ಷಮಿಸಿ, ನೆಟ್‌ವರ್ಕ್ ಸ್ವಲ್ಪ ನಿಧಾನವಾಗಿದೆ. ದಯವಿಟ್ಟು ನಿಮ್ಮ ಆರ್ಡರ್ ಅನ್ನು ಮತ್ತೊಮ್ಮೆ ಚಿಕ್ಕದಾಗಿ ಹೇಳುತ್ತೀರಾ?';
      case 'hinglish':
      default:
        return 'Maaf kijiye ji, thoda network slow lag raha hai. Kya aap apna order ek baar phir short mein bata denge?';
    }
  }

  switch (language) {
    case 'english':
      return 'Sorry, the system is a bit busy right now so I could not process that request. No stock or bill was charged — please try again in a moment.';
    case 'hindi':
      return 'माफ़ कीजिए, अभी सिस्टम थोड़ा व्यस्त है इसलिए मैं आपका ऑर्डर प्रोसेस नहीं कर पाया। कोई स्टॉक या बिल चार्ज नहीं हुआ है — कृपया थोड़ी देर में फिर प्रयास करें।';
    case 'kannada':
      return 'ಕ್ಷಮಿಸಿ, ಸಿಸ್ಟಮ್ ಸ್ವಲ್ಪ ಬ್ಯುಸಿಯಾಗಿದೆ. ಯಾವುದೇ ಸ್ಟಾಕ್ ಅಥವಾ ಬಿಲ್ ಚಾರ್ಜ್ ಆಗಿಲ್ಲ — ದಯವಿಟ್ಟು ಸ್ವಲ್ಪ ಸಮಯದ ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.';
    case 'hinglish':
    default:
      return 'Maaf kijiye ji, abhi system thoda busy hai isliye main aapka order process nahi kar paaya. Koi stock ya bill charge nahi hua hai — kripya thodi der mein dobara try karein.';
  }
}
