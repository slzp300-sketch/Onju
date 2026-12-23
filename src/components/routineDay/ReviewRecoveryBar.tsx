import { Link } from 'react-router-dom';
import { useAuthStore } from '../../store/authStore';
import { useReviewSubmission } from '../../hooks/useReviewSubmission';

/** 저장이 덜 끝난 주간 리뷰를 이어서 하라는 띠. 남은 저장이 없으면 보이지 않는다. */
export default function ReviewRecoveryBar() {
  const owner = useAuthStore(s => s.user?.id);
  const { journal, error } = useReviewSubmission(owner);
  if (!journal && !error) return null;
  return (
    <Link to="/review" className="rd-review">
      <span><b>이어서 저장할 주간 리뷰가 있어요</b>{error && <small>{error}</small>}</span>
      <em>이어 하기</em>
    </Link>
  );
}
