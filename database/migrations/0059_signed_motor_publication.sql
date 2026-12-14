begin;

alter table app.publication_decisions
  drop constraint publication_decisions_policy_version_check;
alter table app.publication_decisions
  add constraint publication_decisions_policy_version_check
  check (policy_version in (
    'superii-auto-publish-v1', 'superii-auto-publish-v2', 'superii-auto-publish-v3'
  ));

comment on constraint publication_decisions_policy_version_check on app.publication_decisions is
  'V3 retains the tokenizer and scanner requirements and verifies reviewed Sii Motor packages. Prior decisions remain valid.';

commit;
