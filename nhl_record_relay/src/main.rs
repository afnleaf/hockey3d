use std::env::var;
use std::net::SocketAddr;

use nhl_record_relay::defaults::*;
use nhl_record_relay::{Config, init_logging, relay};

#[tokio::main]
async fn main() {
    init_logging();

    let cache_dir   = var("RELAY_CACHE_DIR").unwrap_or(CACHE_DIR.into());
    // this is to handle the index.html case for the local dev server
    // comes from the dev script and not set in the infra nix configs
    let index       = var("RELAY_INDEX").ok();
    let bind        = var("RELAY_BIND").unwrap_or(BIND.into());

    let config = Config {
        index:  index.map(Into::into),
        bind:   bind.parse().expect("RELAY_BIND must be host:port"),
        ..Config::new(cache_dir.into())
    };

    axum::serve(
        // listener
        tokio::net::TcpListener::bind(config.bind).await.expect("bind"),
        // app
        relay(config).into_make_service_with_connect_info::<SocketAddr>(),
    ).await.expect("serve");
}
