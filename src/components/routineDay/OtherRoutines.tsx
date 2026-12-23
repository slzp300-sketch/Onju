import { useId } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, X } from '../../icons';
import OverlayDialog from '../ui/OverlayDialog';
import { useOtherRoutines } from '../../hooks/useOtherRoutines';
import './itemDialog.css';

export default function OtherRoutines({ isOpen, date, onClose, onBack }: { isOpen: boolean; date: string; onClose: () => void; onBack: () => void }) {
  const titleId = useId();
  const navigate = useNavigate();
  const rows = useOtherRoutines(date);
  return (
    <OverlayDialog isOpen={isOpen} onClose={onClose} labelledBy={titleId} className="rdi-dialog">
      <div className="flex items-center gap-1 px-2 pt-3 pb-1">
        <button type="button" aria-label="뒤로 가기" className="icon-button" onClick={onBack}><ChevronLeft size={20} /></button>
        <h2 id={titleId} className="min-w-0 flex-1 text-headline1 font-bold">오늘 안 하는 루틴</h2>
        <button type="button" aria-label="닫기" className="icon-button" onClick={onClose}><X size={20} /></button>
      </div>
      <div className="px-2 pb-4">
        {rows.map(r => <button key={r.id} type="button" className="rdi-row" aria-label={`${r.title} 수정`} onClick={() => navigate(r.to)}><span>{r.title}</span><small>{r.label}</small></button>)}
      </div>
    </OverlayDialog>
  );
}
