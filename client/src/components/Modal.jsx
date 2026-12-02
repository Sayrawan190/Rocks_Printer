import { useApp } from '../AppContext.jsx';
import Sheet from './Sheet.jsx';

export default function Modal() {
  const { modal, closeModal } = useApp();
  if (!modal) return null;
  return (
    <Sheet open variant="modal" onClose={closeModal} eyebrow={modal.eyebrow} title={modal.title}>
      {modal.body}
    </Sheet>
  );
}
