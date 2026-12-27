type GeminiResponse = { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

export type ModerationResult = { approved: boolean; reason: string; provider: string };

const blockedTerms = /\b(fuck|shit|bitch|cunt)\b/i;

export async function moderateChat(text: string): Promise<ModerationResult> {
  const fallback = (): ModerationResult => ({
    approved: !blockedTerms.test(text),
    reason: blockedTerms.test(text) ? 'Message rejected by moderation' : 'ok',
    provider: 'deterministic fallback',
  });
  const key = process.env.GEMINI_API_KEY;
  if (!key || (process.env.AI_PROVIDER && process.env.AI_PROVIDER !== 'gemini')) return fallback();

  try {
    const response = await fetch(geminiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `Moderate this cricket chat message for profanity, targeted abuse, threats, or hate. Return only JSON: {"approved":boolean}. Message: ${JSON.stringify(text)}`,
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0,
          maxOutputTokens: 20,
          responseMimeType: 'application/json',
        },
      }),
      signal: AbortSignal.timeout(2500),
    });
    if (!response.ok) return fallback();
    const data = (await response.json()) as GeminiResponse;
    const answer = data.candidates?.[0]?.content?.parts
      ?.map((part) => part.text || '')
      .join('')
      .trim();
    const parsed = answer ? (JSON.parse(answer) as { approved?: unknown }) : undefined;
    if (typeof parsed?.approved !== 'boolean') return fallback();
    return {
      approved: parsed.approved,
      reason: parsed.approved ? 'ok' : 'Message rejected by moderation',
      provider: 'gemini',
    };
  } catch {
    return fallback();
  }
}

export async function generateMatchText(prompt: string, fallback: string): Promise<string> {
  const key = process.env.GEMINI_API_KEY;
  if (!key || (process.env.AI_PROVIDER && process.env.AI_PROVIDER !== 'gemini')) return fallback;

  try {
    const response = await fetch(geminiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `You are a concise cricket commentator. Use only these verified match facts. Do not add names, scores, or events. Return one sentence.\n${prompt}`,
              },
            ],
          },
        ],
        generationConfig: { temperature: 0.45, maxOutputTokens: 90 },
      }),
      signal: AbortSignal.timeout(3500),
    });
    if (!response.ok) return fallback;
    const data = (await response.json()) as GeminiResponse;
    const text = data.candidates?.[0]?.content?.parts
      ?.map((part) => part.text || '')
      .join(' ')
      .trim();
    if (!text || text.length > 240 || /\b\d+(?:\.\d+)?\b/.test(text)) return fallback;
    return text;
  } catch {
    return fallback;
  }
}

/**
 * The server computes the answer first. Gemini may only rephrase that verified
 * answer; numeric or player-name additions cause a deterministic fallback.
 */
export async function generateGroundedAnswer(
  question: string,
  verifiedAnswer: string,
  knownNames: string[]
): Promise<string> {
  const key = process.env.GEMINI_API_KEY;
  if (
    !key ||
    (process.env.AI_PROVIDER && process.env.AI_PROVIDER !== 'gemini') ||
    verifiedAnswer.startsWith("I don't have enough match data")
  )
    return verifiedAnswer;

  try {
    const response = await fetch(geminiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `Rephrase the verified answer naturally for a cricket fan. Do not answer from outside knowledge. Do not add, remove, or change any statistic, player, team, or event. If the question is not answered by the verified answer, return it unchanged. Return only one short sentence.\nQuestion: ${JSON.stringify(question)}\nVerified answer: ${JSON.stringify(verifiedAnswer)}`,
              },
            ],
          },
        ],
        generationConfig: { temperature: 0.1, maxOutputTokens: 100 },
      }),
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) return verifiedAnswer;
    const data = (await response.json()) as GeminiResponse;
    const answer = data.candidates?.[0]?.content?.parts
      ?.map((part) => part.text || '')
      .join(' ')
      .trim();
    if (!answer || answer.length > 280 || /[\r\n]/.test(answer)) return verifiedAnswer;

    const allowedNumbers = new Set(verifiedAnswer.match(/\d+(?:\.\d+)?/g) || []);
    const answerNumbers = answer.match(/\d+(?:\.\d+)?/g) || [];
    if (answerNumbers.some((number) => !allowedNumbers.has(number))) return verifiedAnswer;

    const commonWords = new Set([
      'A',
      'An',
      'The',
      'This',
      'That',
      'There',
      'It',
      'India',
      'Australia',
      'Current',
      'After',
      'Before',
      'With',
      'From',
      'No',
      'Not',
      'One',
      'Run',
      'Runs',
      'Rate',
      'Wicket',
      'Wickets',
      'Six',
      'Sixes',
      'Over',
      'Overs',
      'Match',
      'Score',
      'Target',
      'Required',
      'Leads',
      'Currently',
      'Has',
      'Have',
      'Is',
      'Are',
      'At',
      'To',
      'And',
    ]);
    const allowedNames = new Set(knownNames.flatMap((name) => name.split(/\s+/)));
    const capitalizedWords = answer.match(/\b[A-Z][a-z]{2,}\b/g) || [];
    if (capitalizedWords.some((word) => !commonWords.has(word) && !allowedNames.has(word)))
      return verifiedAnswer;

    return answer;
  } catch {
    return verifiedAnswer;
  }
}
