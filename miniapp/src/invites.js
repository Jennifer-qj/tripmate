export function shareInvitation(state, {from, target} = {}) {
  const trip = state?.trip;
  const editable = from === 'button' && target?.dataset?.access === 'edit';
  const code = trip && !state.local && state.self?.role !== 'viewer' && (editable ? trip.code : trip.view_code);
  return {
    title: code ? (editable ? '一起填写 · ' : '一起看看 · ') + trip.data.title : 'Tripmate 一起去玩',
    path: '/pages/home/index' + (code ? '?trip=' + encodeURIComponent(code) : '')
  };
}
