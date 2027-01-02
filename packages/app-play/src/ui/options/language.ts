import { html } from 'lit';
import { playerLang } from '../../player-copy.ts';
import { applyPlayerLanguage } from '../../player-language.ts';
import { localized } from '../localized.ts';

export const LANGUAGE_OPTIONS = html`
  <fieldset class="options-language">
    <legend class="options-label">${localized('language')}</legend>
    ${(['en', 'ja'] as const).map(
      (lang) => html`
        <label lang=${lang}>
          <input
            type="radio"
            class="radio"
            name="player-language"
            value=${lang}
            .checked=${localized(() => playerLang() === lang)}
            @change=${() => applyPlayerLanguage(lang)}
          />
          ${lang === 'ja' ? '日本語' : 'English'}
        </label>
      `,
    )}
  </fieldset>
`;
