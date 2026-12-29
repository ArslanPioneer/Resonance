#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use resonance_player::Booklet;
use resonance_player::{Action, Catalog, Db, Filters, Library, Player, Result, Status, FORMATS};
use resonance_player::{Playlist, PlaylistEdit};
use std::{
    path::PathBuf,
    sync::{Arc, Mutex},
};
use tauri::{AppHandle, DragDropEvent, Emitter, Manager, State, WindowEvent};
use tauri_plugin_dialog::DialogExt;

#[tauri::command]
async fn booklet(db: State<'_, Db>, id: i64) -> Result<Booklet> {
    let db = db.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let album = db.lock().unwrap().album_source(id)?;
        Ok(album.booklet())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn album_photo(
    db: State<'_, Db>,
    cache: State<'_, PathBuf>,
    id: i64,
    name: String,
    large: bool,
) -> Result<tauri::ipc::Response> {
    let db = db.inner().clone();
    let cache = cache.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let album = db.lock().unwrap().album_source(id)?;
        album
            .render(&name, large, &cache)
            .map(tauri::ipc::Response::new)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn choose_cover(db: State<'_, Db>, id: i64, name: Option<String>) -> Result<()> {
    let db = db.inner().clone();
    tauri::async_runtime::spawn_blocking(move || db.lock().unwrap().choose_cover(id, name))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn playlists(db: State<'_, Db>, edit: Option<PlaylistEdit>) -> Result<Vec<Playlist>> {
    let db = db.inner().clone();
    tauri::async_runtime::spawn_blocking(move || db.lock().unwrap().playlists(edit))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn status(player: State<Player>) -> Status {
    player.status()
}
#[tauri::command]
fn control(player: State<Player>, action: Action) -> Result<()> {
    player.act(action)
}
#[tauri::command]
async fn library(db: State<'_, Db>) -> Result<Catalog> {
    let db = db.inner().clone();
    tauri::async_runtime::spawn_blocking(move || db.lock().unwrap().catalog())
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn filter_library(app: AppHandle, filters: Filters) -> Result<Catalog> {
    tauri::async_runtime::spawn_blocking(move || {
        let db = app.state::<Db>();
        let lib = db.lock().unwrap();
        lib.set_filters(&filters)?;
        let view = lib.catalog()?;
        app.state::<Player>()
            .refresh(view.tracks.clone(), None, false)?;
        Ok(view)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn change_song(app: AppHandle, id: i64, removed: bool) -> Result<(Catalog, Vec<Playlist>)> {
    tauri::async_runtime::spawn_blocking(move || {
        let db = app.state::<Db>();
        let mut lib = db.lock().unwrap();
        lib.set_removed(id, removed)?;
        let view = lib.catalog()?;
        let player = app.state::<Player>();
        if removed {
            player.remove(id)?
        } else {
            player.refresh(view.tracks.clone(), None, false)?
        }
        Ok((view, lib.playlists(None)?))
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn like(db: State<'_, Db>, id: i64) -> Result<()> {
    let db = db.inner().clone();
    tauri::async_runtime::spawn_blocking(move || db.lock().unwrap().like(id))
        .await
        .map_err(|e| e.to_string())?
}
fn scan(app: AppHandle, paths: Vec<PathBuf>, discover: bool) {
    if paths.is_empty() {
        return;
    }
    let _ = app.emit("scanning", ());
    tauri::async_runtime::spawn_blocking(move || {
        let result = (|| -> Result<usize> {
            let db = app.state::<Db>();
            let mut lib = db.lock().unwrap();
            let single_file = paths.len() == 1 && paths[0].is_file();
            let (id, skipped) = lib.import(paths)?;
            let player = app.state::<Player>();
            let status = player.status();
            let keep_current = status.playing || (discover && status.id.is_some());
            let tracks = lib.list()?;
            let selected = (!keep_current && tracks.iter().any(|t| t.id == id)).then_some(id);
            player.refresh(tracks, selected, !single_file)?;
            Ok(skipped)
        })();
        let note = match result {
            Ok(0) => String::new(),
            Ok(n) => format!("上次掃描略過 {n} 個無法讀取的項目，其他歌曲已加入曲庫。"),
            Err(e) => e,
        };
        let _ = app.emit("imported", note);
    });
}
#[tauri::command]
fn discover(app: AppHandle) -> Result<()> {
    let mut roots = Vec::new();
    for dir in [app.path().audio_dir(), app.path().download_dir()]
        .into_iter()
        .flatten()
    {
        if dir.is_dir() && !roots.contains(&dir) {
            roots.push(dir);
        }
    }
    if roots.is_empty() {
        return Err("找不到系統音樂或下載資料夾，請自行選擇資料夾。".into());
    }
    scan(app, roots, true);
    Ok(())
}
#[tauri::command]
fn browse(app: AppHandle, folder: bool) {
    let dialog = app.dialog().file();
    if folder {
        dialog.pick_folders(move |file| {
            scan(
                app,
                file.into_iter()
                    .flatten()
                    .filter_map(|p| p.into_path().ok())
                    .collect(),
                false,
            )
        });
    } else {
        let mut formats = FORMATS.to_vec();
        formats.push("cue");
        dialog
            .add_filter("音樂與 CUE", &formats)
            .pick_files(move |files| {
                scan(
                    app,
                    files
                        .into_iter()
                        .flatten()
                        .filter_map(|p| p.into_path().ok())
                        .collect(),
                    false,
                )
            });
    }
}
fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let data = match std::env::var_os("RESONANCE_DATA_DIR") {
                Some(d) => PathBuf::from(d),
                None => app.path().app_data_dir()?,
            };
            std::fs::create_dir_all(&data)?;
            let db = Arc::new(Mutex::new(
                Library::open(&data.join("library.sqlite3")).map_err(std::io::Error::other)?,
            ));
            let player = Player::new(db.clone());
            {
                let lib = db.lock().unwrap();
                let tracks = lib.list().map_err(std::io::Error::other)?;
                let id = lib
                    .last()
                    .filter(|i| tracks.iter().any(|t| t.id == *i))
                    .or_else(|| tracks.first().map(|t| t.id));
                player
                    .refresh(tracks, id, false)
                    .map_err(std::io::Error::other)?;
            }
            app.manage(db);
            app.manage(data.join("thumbnails"));
            app.manage(player);
            scan(
                app.handle().clone(),
                std::env::args_os()
                    .skip(1)
                    .map(PathBuf::from)
                    .filter(|p| p.exists())
                    .collect(),
                false,
            );
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }) = event {
                scan(window.app_handle().clone(), paths.clone(), false)
            }
        })
        .invoke_handler(tauri::generate_handler![
            library,
            booklet,
            album_photo,
            choose_cover,
            playlists,
            filter_library,
            change_song,
            like,
            browse,
            discover,
            control,
            status
        ])
        .run(tauri::generate_context!())
        .expect("Resonance startup failed")
}
