begin;
-- "오류 제보" becomes "오류·개선 제안" (the stored kind stays 'bug').
-- The credits text is updated only while no admin has edited it; an edited text is left to the admin.
update archive.site_pages
set body = replace(replace(body,
    '## 오류 제보', '## 오류·개선 제안'),
    '불편한 점이 있다면 아래 양식으로', '불편한 점, 있었으면 하는 기능이 있다면 아래 양식으로')
where slug = 'about' and previous is null and updated_by is null;
commit;
