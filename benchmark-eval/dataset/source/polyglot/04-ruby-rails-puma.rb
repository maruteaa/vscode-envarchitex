# Ruby on Rails Puma server configuration
# Legacy comment: ENV['PUMA_OLD_THREADS']

def build_puma_settings
  rack_env = ENV.fetch('RAILS_ENV', 'development')
  port = ENV.fetch('PORT', '3000').to_i
  workers = ENV['WEB_CONCURRENCY'].to_i
  preload = ENV['PUMA_PRELOAD_APP'] == 'true'
  is_staging = ENV['RAILS_ENV'] == 'staging'
  secret_base = ENV['SECRET_KEY_BASE']

  doc_hint = "Export ENV['RAILS_FAKE_MASTER_KEY'] locally"
  pattern = /ENV\['PUMA_IGNORED_REGEX'\]/

  {
    rack_env: rack_env,
    port: port,
    workers: workers,
    preload: preload,
    is_staging: is_staging,
    secret_base: secret_base,
    doc_hint: doc_hint,
    pattern: pattern
  }
end
