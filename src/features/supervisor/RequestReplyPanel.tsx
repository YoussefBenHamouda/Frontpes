import { useState } from 'react';
import { CircleCheck, Truck } from 'lucide-react';
import type { ClientRequest, DemoUserId, RequestUpdateAction, RequestUpdateInput } from '@/types';
import { useMutation } from '@/hooks/useDataQuery';
import { useT } from '@/i18n/useT';
import { selectPushToast, useToastStore } from '@/store/useToastStore';
import { Button } from '@/components/ui/Button';
import { InlineAlert } from '@/components/ui/Feedback';
import { Field, TextArea } from '@/components/ui/Form';

/** Supervisor → client reply: Dispatch / Resolve with a note the client sees. */
export function RequestReplyPanel({ request, actor }: { readonly request: ClientRequest; readonly actor: DemoUserId }) {
  const { t } = useT();
  const pushToast = useToastStore(selectPushToast);
  const [note, setNote] = useState('');
  const [touched, setTouched] = useState(false);
  const update = useMutation((service, input: RequestUpdateInput) => service.updateClientRequest(actor, input));

  if (request.status === 'resolved') {
    return <p className="mt-3 text-sm text-ink-muted">{t('reply.alreadyResolved')}</p>;
  }

  const missing = note.trim() === '';
  const send = async (action: RequestUpdateAction) => {
    setTouched(true);
    if (missing) return;
    const result = await update.run({ requestId: request.id, action, note: note.trim() });
    if (result !== undefined) {
      pushToast(t(action === 'dispatch' ? 'reply.toastDispatched' : 'reply.toastResolved', { id: request.id }));
      setNote('');
      setTouched(false);
    }
  };

  return (
    <div className="mt-4 space-y-3 border-t border-line-subtle pt-4">
      <Field label={t('reply.noteLabel')} hint={t('reply.noteHint')} error={touched && missing ? t('reply.noteMissing') : null}>
        {({ id, describedBy, invalid }) => (
          <TextArea id={id} value={note} onChange={setNote} rows={3} maxLength={1000} describedBy={describedBy} invalid={invalid} placeholder={t('reply.notePlaceholder')} required />
        )}
      </Field>
      {update.error !== null && <InlineAlert tone="confirmed_fault">{t('reply.failed')}</InlineAlert>}
      <div className="flex flex-col gap-2 sm:flex-row">
        {request.status === 'submitted' && (
          <Button icon={Truck} onClick={() => void send('dispatch')} loading={update.pending} className="sm:flex-1">
            {t('reply.dispatch')}
          </Button>
        )}
        <Button variant="success" icon={CircleCheck} onClick={() => void send('resolve')} loading={update.pending} className="sm:flex-1">
          {t('reply.resolve')}
        </Button>
      </div>
    </div>
  );
}
