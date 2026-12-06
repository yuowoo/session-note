-- Scores reference the criterion ID, so the rename preserves every review's score.
update archive.criteria
set label = '재미', description = '시나리오 콘텐츠의 재미, 흥미, 즐거움 요소.'
where active and label = '행동의 자유도';
