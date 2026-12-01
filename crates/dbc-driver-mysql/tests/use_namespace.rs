//! Choosing a tab's database (D-046): `use_namespace` runs `USE` on that connection only.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)] // test code

use dbc_core::driver::{ConnectionConfig, Driver, Endpoint, TlsConfig};
use dbc_core::result::ExecuteOptions;
use dbc_core::schema::NamespaceRef;
use dbc_driver_mysql::MysqlDriver;
use testcontainers_modules::mysql::Mysql;
use testcontainers_modules::testcontainers::ImageExt;
use testcontainers_modules::testcontainers::runners::AsyncRunner;

fn database(name: &str) -> NamespaceRef {
    NamespaceRef {
        catalog: None,
        schema: Some(name.into()),
    }
}

#[tokio::test]
#[ignore = "needs Docker"]
async fn unqualified_names_resolve_in_the_used_database_on_that_connection_only() {
    // Arrange
    let container = Mysql::default().with_tag("8.4").start().await.unwrap();
    let port = container.get_host_port_ipv4(3306).await.unwrap();
    let config = ConnectionConfig {
        endpoint: Endpoint::Tcp {
            dial_host: "127.0.0.1".into(),
            dial_port: port,
            server_name: "localhost".into(),
        },
        database: None,
        user: Some("root".into()),
        password: None,
        tls: TlsConfig::default(),
        read_only: false,
        options: Default::default(),
    };
    let options = ExecuteOptions::default();
    let tab = MysqlDriver.connect(&config).await.unwrap();
    let other = MysqlDriver.connect(&config).await.unwrap();
    tab.execute("CREATE DATABASE `odd db`", &options)
        .await
        .unwrap();
    let before = tab
        .execute("CREATE TABLE t (id INT)", &options)
        .await
        .err()
        .map(|e| e.message);

    // Act
    tab.use_namespace(&database("odd db")).await.unwrap();
    tab.execute("CREATE TABLE t (id INT)", &options)
        .await
        .unwrap();

    // Assert
    assert!(before.is_some_and(|m| m.contains("No database selected")));
    assert_eq!(
        tab.default_namespace().await.unwrap(),
        Some(database("odd db"))
    );
    assert_eq!(other.default_namespace().await.unwrap(), None);
    let missing = tab.use_namespace(&database("missing")).await;
    assert!(missing.is_err());
    assert_eq!(
        tab.default_namespace().await.unwrap(),
        Some(database("odd db"))
    );
}
