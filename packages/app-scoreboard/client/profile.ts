/** Pure helpers of the pages' client script (main.ts): messages for API errors and the icon's square crop. */
import { clientMessages, type ClientMessages } from './messages.ts';

/** A message for an error the account API answered (`{ error, detail? }`), for the settings and play pages. */
export function describeAccountError(
  error: string,
  detail?: string,
  messages: ClientMessages = clientMessages('en'),
): string {
  const m = messages.errors;
  switch (error) {
    case 'invalid-handle':
      return detail === 'reserved' ? m.handleReserved : m.handleFormat;
    case 'invalid-display-name':
      if (detail === 'empty') return m.nameEmpty;
      if (detail === 'length') return m.nameLength;
      return m.nameCharacters;
    case 'handle-taken':
      return m.handleTaken;
    case 'avatar-too-large':
      return m.avatarTooLarge;
    case 'unsupported-image':
      return m.unsupportedImage;
    case 'sign-in-required':
      return m.signInRequired;
    case 'not-your-score':
      return m.notYourScore;
    case 'invalid-event-title':
      return m.eventTitle;
    case 'invalid-event-description':
      return m.eventDescription;
    case 'invalid-event-ruleset':
      return m.eventRuleset;
    case 'invalid-event-period':
      return m.eventPeriod;
    case 'invalid-event-charts':
      return detail !== undefined ? m.eventChartUnknown(detail) : m.eventCharts;
    case 'account-required':
      return m.accountRequired;
    case 'event-limit':
      return m.eventLimit;
    case 'event-closed':
      return m.eventClosed;
    case 'event-full':
      return m.eventFull;
    case 'rivals-not-allowed':
      return m.rivalsNotAllowed;
    case 'rival-limit':
      return m.rivalLimit;
    case 'invalid-rival-order':
    case 'rival-order-stale':
      return m.rivalOrderStale;
    case 'cannot-rival-yourself':
      return m.cannotRivalSelf;
    case 'cannot-block-yourself':
      return m.cannotBlockSelf;
    case 'not-found':
      return m.notFound;
    default:
      return /^http-5[0-9]{2}$/u.test(error) ? m.server : m.unknown;
  }
}

/** The largest centred square of a `width` x `height` image: the part an icon keeps. */
export function centerSquare(width: number, height: number): { x: number; y: number; size: number } {
  const size = Math.min(width, height);
  return { x: Math.floor((width - size) / 2), y: Math.floor((height - size) / 2), size };
}
