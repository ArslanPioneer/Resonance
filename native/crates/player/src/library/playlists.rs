use super::{Library, Result};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

#[derive(Serialize)]
pub struct Playlist {
    id: i64,
    name: String,
    ids: Vec<i64>,
}
#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum PlaylistEdit {
    Create { name: String, ids: Vec<i64> },
    Add { id: i64, ids: Vec<i64> },
    Remove { id: i64, track: i64 },
    Rename { id: i64, name: String },
    Delete { id: i64 },
}
fn sql(e: rusqlite::Error) -> String {
    e.to_string()
}
fn valid_name(db: &Connection, name: &str, except: i64) -> Result<String> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > 60 {
        return Err("請輸入 1 至 60 個字的歌單名稱".into());
    }
    if db
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM playlists WHERE name=? AND id<>?)",
            params![name, except],
            |row| row.get::<_, bool>(0),
        )
        .map_err(sql)?
    {
        return Err("已有同名歌單，請換個名稱".into());
    }
    Ok(name.to_owned())
}
fn append(db: &Connection, id: i64, ids: Vec<i64>) -> Result<()> {
    let mut stmt=db.prepare("INSERT INTO playlist_tracks(playlist,track) VALUES(?,?) ON CONFLICT(playlist,track) DO NOTHING").map_err(sql)?;
    for track in ids {
        stmt.execute([id, track]).map_err(sql)?;
    }
    Ok(())
}
impl Library {
    pub fn playlists(&mut self, edit: Option<PlaylistEdit>) -> Result<Vec<Playlist>> {
        use PlaylistEdit::*;
        let tx = self.0.transaction().map_err(sql)?;
        if let Some(change) = edit {
            match change {
                Create { name, ids } => {
                    let name = valid_name(&tx, &name, 0)?;
                    tx.execute("INSERT INTO playlists(name) VALUES(?)", [name])
                        .map_err(sql)?;
                    append(&tx, tx.last_insert_rowid(), ids)?;
                }
                Add { id, ids } => append(&tx, id, ids)?,
                Remove { id, track } => {
                    tx.execute(
                        "DELETE FROM playlist_tracks WHERE playlist=? AND track=?",
                        [id, track],
                    )
                    .map_err(sql)?;
                }
                Rename { id, name } => {
                    let name = valid_name(&tx, &name, id)?;
                    tx.execute("UPDATE playlists SET name=? WHERE id=?", params![name, id])
                        .map_err(sql)?;
                }
                Delete { id } => {
                    tx.execute("DELETE FROM playlists WHERE id=?", [id])
                        .map_err(sql)?;
                }
            }
        }
        let lists = read_lists(&tx).map_err(sql)?;
        tx.commit().map_err(sql)?;
        Ok(lists)
    }
}
fn read_lists(db: &Connection) -> rusqlite::Result<Vec<Playlist>> {
    let mut stmt=db.prepare("SELECT p.id,p.name,t.track FROM playlists p LEFT JOIN playlist_tracks t ON t.playlist=p.id AND t.track NOT IN (SELECT song_id FROM removed_songs) ORDER BY p.id DESC,t.entry")?;
    let mut rows = stmt.query([])?;
    let mut lists = Vec::<Playlist>::new();
    while let Some(row) = rows.next()? {
        let id = row.get(0)?;
        if lists.last().map(|p| p.id) != Some(id) {
            lists.push(Playlist {
                id,
                name: row.get(1)?,
                ids: vec![],
            });
        }
        if let Some(track) = row.get(2)? {
            lists.last_mut().unwrap().ids.push(track);
        }
    }
    Ok(lists)
}

#[cfg(test)]
mod tests {
    use super::super::Library;
    use super::PlaylistEdit::*;
    use std::path::Path;

    #[test]
    fn removed_songs_survive_restart_and_restore_playlist_order() {
        let path = std::env::temp_dir().join(format!(
            "resonance-remove-{}-{}.db",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let mut db = Library::open(&path).unwrap();
        db.0.execute_batch("INSERT INTO songs(id,path,folder,album,artist,title,seconds,format) VALUES (1,'test.wav','dir','demo','a','one',10,'WAV'),(2,'other.wav','dir','demo','a','two',20,'WAV')").unwrap();
        db.playlists(Some(Create {
            name: "Test".into(),
            ids: vec![2, 1],
        }))
        .unwrap();
        db.like(2).unwrap();
        db.set_removed(2, true).unwrap();
        drop(db);
        let mut db = Library::open(&path).unwrap();
        assert_eq!(db.catalog().unwrap().removed[0].id, 2);
        assert_eq!(db.catalog().unwrap().total, 1);
        assert_eq!(db.playlists(None).unwrap()[0].ids, [1]);
        db.set_removed(1, true).unwrap();
        assert!(db.list().unwrap().is_empty());
        db.set_removed(2, false).unwrap();
        db.set_removed(1, false).unwrap();
        assert_eq!(db.playlists(None).unwrap()[0].ids, [2, 1]);
        assert!(db.list().unwrap().iter().any(|t| t.id == 2 && t.liked));
        drop(db);
        std::fs::remove_file(path).unwrap();
    }
    #[test]
    fn playlist_edits_are_atomic_and_preserve_order_and_files() {
        let mut db = Library::open(Path::new(":memory:")).unwrap();
        db.0.execute_batch(
            "INSERT INTO songs(id,path,folder) VALUES (1,'a','x'),(2,'b','x'),(3,'c','y');",
        )
        .unwrap();
        let list = db
            .playlists(Some(Create {
                name: " 夜晚 ".into(),
                ids: vec![3, 1, 3],
            }))
            .unwrap()
            .remove(0);
        assert_eq!(list.name, "夜晚");
        let id = list.id;
        assert!(db
            .playlists(Some(Create {
                name: "夜晚".into(),
                ids: vec![]
            }))
            .is_err());
        assert!(db
            .playlists(Some(Add {
                id,
                ids: vec![2, 999]
            }))
            .is_err());
        assert_eq!(db.playlists(None).unwrap()[0].ids, [3, 1]);
        db.playlists(Some(Add {
            id,
            ids: vec![1, 2],
        }))
        .unwrap();
        db.playlists(Some(Remove { id, track: 1 })).unwrap();
        db.playlists(Some(Add { id, ids: vec![1] })).unwrap();
        let lists = db
            .playlists(Some(Rename {
                id,
                name: "通勤".into(),
            }))
            .unwrap();
        assert_eq!(lists[0].name, "通勤");
        assert_eq!(lists[0].ids, [3, 2, 1]);
        assert!(db.playlists(Some(Delete { id })).unwrap().is_empty());
        assert_eq!(
            db.0.query_row("SELECT count(*) FROM songs", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            3
        );
        assert_eq!(
            db.0.query_row("SELECT count(*) FROM playlist_tracks", [], |r| r
                .get::<_, i64>(0))
                .unwrap(),
            0
        );
    }
}
