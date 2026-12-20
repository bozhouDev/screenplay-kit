import type { ScriptScene } from '@screenplay-kit/schema';

const RELATIVE_FLASHBACK_RE =
  /(?:\[\s*|\(\s*|(?:^|[-–—,\s]))(?:(?:\d+|ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|SEVERAL|MANY|A\s+FEW)\s+)?(?:YEARS?|MONTHS?|WEEKS?|DAYS?)\s+(?:AGO|EARLIER)\b/;

const FB_SCENE_LABEL_RE = /^FB\d+[A-Z0-9]*$/i;

const TRUSTED_COMMA_TIME_RE =
  /\b(?:DAY|NIGHT|DAWN|DUSK|MORNING|AFTERNOON|EVENING|MIDNIGHT|SUNRISE|SUNSET|CONTINUOUS|CONTINUED|CONT\.?|CONT'D|SAME\s+TIME|SAME\s+DAY|SAME|LATER|MOMENTS?\s+LATER|MINUTES?\s+LATER|HOURS?\s+LATER|NEXT\s+(?:DAY|MORNING|NIGHT|EVENING|AFTERNOON)|FOLLOWING\s+(?:DAY|MORNING|NIGHT|EVENING|AFTERNOON)|FLASHBACK|FLASH\s+FORWARD|DREAM|AGO|EARLIER)\b/;

/**
 * Infers deterministic Story Days (`DAY 1`, `NIGHT 1`, `DAY 2`, `FLASHBACK · NIGHT`, etc.)
 * strictly from structural cues in screenplay order.
 */
export function estimateStoryDays(scenes: ScriptScene[]): string[] {
  let day = 1;
  let previousNight = false;
  return scenes.map((scene, index) => {
    const heading = scene.slugline.toUpperCase();
    const lead = scene.blocks[0];
    const cue = lead?.type === 'action' ? lead.text.trim().toUpperCase() : '';
    const night = scene.timeOfDay === 'NIGHT' || scene.timeOfDay === 'DUSK';
    const phase = night ? 'NIGHT' : 'DAY';

    const dashParts = heading.split(/\s+[-–—]{1,2}\s+/);
    const dashTail = dashParts.slice(1).join(' ').trim();
    const commaParts = heading.split(/\s*,\s*/);
    const commaTail =
      commaParts.length > 1 ? commaParts[commaParts.length - 1].trim() : '';
    const trustedCommaTail =
      commaTail && TRUSTED_COMMA_TIME_RE.test(commaTail) ? commaTail : '';
    const time = [dashTail, !dashTail ? trustedCommaTail : '']
      .filter(Boolean)
      .join(' ')
      .trim();

    const explicit = time.match(/\b(?:DAY|NIGHT)\s+#?([1-9]\d{0,2})\b/);
    const same =
      /\b(?:CONTINUOUS|CONTINUED|SAME TIME|SAME DAY|SAME|INTERCUT)\b/.test(
        time
      );
    const next =
      /\b(?:THE )?(?:NEXT|FOLLOWING) (?:DAY|MORNING|NIGHT|EVENING|AFTERNOON)\b/.test(
        time
      ) ||
      /^(?:THE )?(?:NEXT|FOLLOWING) (?:DAY|MORNING|NIGHT|EVENING|AFTERNOON)\b/.test(
        cue
      );

    const endsCutaway =
      /\b(?:END (?:FLASHBACK|FLASH FORWARD|DREAM)|BACK TO PRESENT|PRESENT DAY)\b/.test(
        heading
      );
    const explicitCutaway = heading.match(
      /\b(FLASHBACK|FLASH FORWARD|DREAM)\b/
    );
    const hasRelativePast =
      RELATIVE_FLASHBACK_RE.test(time) ||
      /\[\s*(?:(?:\d+|ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|SEVERAL|MANY|A\s+FEW)\s+)?(?:YEARS?|MONTHS?|WEEKS?|DAYS?)\s+(?:AGO|EARLIER)\s*\]/.test(
        heading
      ) ||
      /\(\s*(?:(?:\d+|ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|SEVERAL|MANY|A\s+FEW)\s+)?(?:YEARS?|MONTHS?|WEEKS?|DAYS?)\s+(?:AGO|EARLIER)\s*\)/.test(
        heading
      );
    const hasFbLabel = FB_SCENE_LABEL_RE.test(
      scene.sceneNumberLabel?.trim() || ''
    );

    if (!endsCutaway && (explicitCutaway || hasRelativePast || hasFbLabel)) {
      const cutawayLabel = explicitCutaway ? explicitCutaway[1] : 'FLASHBACK';
      return explicit
        ? `${phase} ${Number(explicit[1])}`
        : `${cutawayLabel} · ${phase}`;
    }

    if (explicit) {
      day = Number(explicit[1]);
    } else if (index > 0 && (next || (!same && previousNight && !night))) {
      day++;
    }
    previousNight = night;
    return `${phase} ${day}`;
  });
}
