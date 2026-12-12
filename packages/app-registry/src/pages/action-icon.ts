import { html, unsafeHTML } from '@be-music/service-web-theme/server';
import {
  ArrowDown,
  ArrowUp,
  Check,
  CircleOff,
  FilePlus,
  FolderPlus,
  Lock,
  Pause,
  Play,
  Plus,
  X,
  Download,
  RefreshCw,
  RotateCw,
  Save,
  Search,
  Send,
  Settings,
  Trash2,
  Unlock,
  Upload,
  UserRoundCog,
  UserRoundMinus,
  UserRoundPlus,
} from 'lucide-static';
const icons = {
  ArrowDown,
  ArrowUp,
  Check,
  CircleOff,
  FilePlus,
  FolderPlus,
  Lock,
  Pause,
  Play,
  Plus,
  X,
  Download,
  RefreshCw,
  RotateCw,
  Save,
  Search,
  Send,
  Settings,
  Trash2,
  Unlock,
  Upload,
  UserRoundCog,
  UserRoundMinus,
  UserRoundPlus,
};
// Only local Lucide assets reach unsafeHTML. The adjacent text supplies the accessible name.
export function actionIcon(name: keyof typeof icons) {
  return html`<span aria-hidden="true" class="inline-flex shrink-0 [&>svg]:size-4"
    >${unsafeHTML(icons[name].trim())}</span
  >`;
}
