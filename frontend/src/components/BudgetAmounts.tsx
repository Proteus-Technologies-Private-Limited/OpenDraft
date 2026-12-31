/** Hiding budget amounts on screen: the button, in the budget and above any report that shows its money. */
import React from 'react';
import { useTranslation } from 'react-i18next';
import { FaEye, FaEyeSlash } from 'react-icons/fa';
import { useBudgetAmountsStore } from '../stores/budgetAmountsStore';
import '../styles/budget.css';

export const HideAmountsButton: React.FC = () => {
  const { t } = useTranslation(['tools']);
  const { hidden, setHidden } = useBudgetAmountsStore();
  return (
    <button type="button" className="budget-hide-amounts" onClick={() => setHidden(!hidden)}>
      {hidden ? <FaEye aria-hidden="true" /> : <FaEyeSlash aria-hidden="true" />}
      {t(hidden ? 'budget.showAmounts' : 'budget.hideAmounts')}
    </button>
  );
};

/** Says that amounts are hidden, and that a file exported now still has them. */
export const AmountsHiddenNote: React.FC = () => {
  const { t } = useTranslation(['tools']);
  const hidden = useBudgetAmountsStore((s) => s.hidden);
  return <span className="budget-amounts-hidden" role="status">{hidden && t('budget.amountsHidden')}</span>;
};
