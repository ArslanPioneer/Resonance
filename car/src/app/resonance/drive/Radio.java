package app.resonance.drive;

import android.app.*;
import android.content.*;
import android.media.*;
import android.media.session.*;
import android.net.Uri;
import android.os.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;

public final class Radio extends Service {
    final class Link extends Binder { Radio player(){return Radio.this;} }
    final Link link=new Link();
    final Handler main=new Handler(Looper.getMainLooper());
    final ExecutorService io=Executors.newSingleThreadExecutor();
    final List<Library.Song> queue=new ArrayList<>();
    final List<Library.Song> removed=new ArrayList<>();
    private final List<Library.Song> scanned=new ArrayList<>();
    private final Set<String> excluded=new HashSet<>();
    private final AudioAttributes attributes=new AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build();
    private AudioManager audio;
    private AudioFocusRequest focus;
    private MediaSession session;
    private MediaPlayer player;
    private SharedPreferences prefs;
    private boolean foreground,focusHeld,resumeOnGain,finished;
    private long base,restore;
    int index,mode;
    boolean scanning,playing,ready,loading;
    String status="請先選擇 USB 音樂資料夾";
    Runnable listener;
    private final BroadcastReceiver unplugged=new BroadcastReceiver(){
        @Override public void onReceive(Context ctx,Intent intent){pause(false);}
    };
    @Override public IBinder onBind(Intent intent){return link;}
    public int onStartCommand(Intent intent,int flags,int startId){
        if(intent!=null&&"stop".equals(intent.getAction()))stopPlayback();
        return START_NOT_STICKY;
    }
    @Override public void onCreate(){
        super.onCreate();
        prefs=getSharedPreferences("drive",MODE_PRIVATE);
        excluded.addAll(prefs.getStringSet("removed",Collections.emptySet()));
        mode=prefs.getInt("mode",0);
        audio=getSystemService(AudioManager.class);
        focus=new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
            .setAudioAttributes(attributes).setOnAudioFocusChangeListener(this::focusChanged,main).build();
        session=new MediaSession(this,"Resonance Drive");
        session.setCallback(new MediaSession.Callback(){
            public void onPlay(){play();}
            public void onPause(){pause(false);}
            public void onStop(){stopPlayback();}
            public void onSeekTo(long value){seek(value);}
            public void onSkipToNext(){skip(1);}
            public void onSkipToPrevious(){skip(-1);}
        });
        session.setSessionActivity(openApp());
        getSystemService(NotificationManager.class).createNotificationChannel(
            new NotificationChannel("music","音樂播放",NotificationManager.IMPORTANCE_LOW));
        IntentFilter filter=new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
        if(Build.VERSION.SDK_INT>=33)registerReceiver(unplugged,filter,RECEIVER_NOT_EXPORTED);
        else registerReceiver(unplugged,filter);
        String root=prefs.getString("tree",null);
        if(root!=null)scan(Uri.parse(root),Collections.emptyList());
    }
    PendingIntent openApp(){
        return PendingIntent.getActivity(this,0,new Intent(this,Main.class),PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
    }
    void rescan(){
        String root=prefs.getString("tree",null);
        if(root!=null)scan(Uri.parse(root),Collections.emptyList());else say("請重新選取 USB 資料夾或音檔");
    }
    boolean hasTree(){return prefs.contains("tree");}
    void scan(Uri root,List<Uri> files){
        if(scanning)return;
        scanning=true;say("正在讀取音樂與 CUE…");
        io.execute(()->{
            Library lib=new Library(this);
            try{lib.scan(root,files);}
            catch(Exception bad){
                main.post(()->{scanning=false;say("無法讀取 USB，請確認已掛載並重新選擇資料夾");});
                return;
            }
            main.post(()->{
                if(finished)return;
                scanning=false;
                if(lib.songs.isEmpty()){
                    say("沒有可讀的 FLAC 或 PCM WAV，請確認檔案與 USB 權限");return;
                }
                stopPlayback();
                scanned.clear();scanned.addAll(lib.songs);
                rebuildQueue();index=0;restore=0;
                String last=prefs.getString("last","");
                for(int k=0;k<queue.size();k++)if(queue.get(k).key().equals(last)){index=k;restore=prefs.getLong("pos",0);break;}
                String old=prefs.getString("tree",null);
                SharedPreferences.Editor edit=prefs.edit();
                if(root!=null)edit.putString("tree",root.toString());else edit.remove("tree");
                edit.apply();
                if(old!=null&&!old.equals(prefs.getString("tree",""))){
                    try{getContentResolver().releasePersistableUriPermission(Uri.parse(old),Intent.FLAG_GRANT_READ_URI_PERMISSION);}catch(Exception ignored){}
                }
                int cues=0;
                for(Library.Song s:queue)if(s.start>=0)cues++;
                say(queue.size()+" 首"+(cues>0?"   ·   CUE "+cues+" 首":"")+(lib.skipped>0?"   ·   略過 "+lib.skipped+" 項":""));
            });
        });
    }
    private void rebuildQueue(){
        queue.clear();
        removed.clear();
        for(Library.Song s:scanned){
            (excluded.contains(s.removalKey())?removed:queue).add(s);
        }
    }
    void setRemoved(Library.Song target,boolean remove){
        if(scanning||finished||!(remove?queue:removed).contains(target))return;
        String key=target.removalKey();
        Library.Song current=song();
        boolean changing=current!=null&&remove&&current.removalKey().equals(key);
        boolean resume=changing&&(playing||loading);
        if(remove)excluded.add(key);else excluded.remove(key);
        prefs.edit().putStringSet("removed",new HashSet<>(excluded)).apply();
        if(changing)stopPlayback();
        rebuildQueue();
        if(changing||current==null){
            restore=0;
            if(index>=queue.size())index=0;
            if(queue.isEmpty())prefs.edit().remove("last").remove("pos").apply();
            else save();
        }else index=queue.indexOf(current);
        if(resume&&!queue.isEmpty())play();
        else say(queue.size()+" 首   ·   "+(remove?"已移除":"已復原"));
    }
    Library.Song song(){return queue.isEmpty()?null:queue.get(index);}
    void say(String s){status=s;changed();}
    void changed(){if(listener!=null)listener.run();}
    void setMode(){
        mode=(mode+1)%3;prefs.edit().putInt("mode",mode).apply();changed();
    }
    void select(int n){
        if(n<0||n>=queue.size())return;
        releasePlayer();index=n;restore=0;play();
    }
    void skip(int dir){
        if(!queue.isEmpty())select((index+queue.size()+dir)%queue.size());
    }
    void toggle(){if(playing||loading)pause(false);else play();}
    void play(){
        if(song()==null||loading||playing||finished)return;
        resumeOnGain=false;
        try{
            if(!foreground){
                startService(new Intent(this,Radio.class));
                startForeground(41,notification());foreground=true;
            }
            if(!focusHeld){
                focusHeld=audio.requestAudioFocus(focus)==AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
                if(!focusHeld){fail("車機暫時無法提供音訊焦點，請稍後重試");return;}
            }
            session.setActive(true);
            if(ready&&player!=null){begin();return;}
            loading=true;status="正在載入…";
            Library.Song s=song();MediaPlayer p=new MediaPlayer();player=p;
            p.setAudioAttributes(attributes);p.setWakeMode(this,PowerManager.PARTIAL_WAKE_LOCK);
            p.setOnErrorListener((mp,w,x)->{if(mp==player)fail("播放失敗，請檢查 USB 或音檔格式");return true;});
            p.setOnCompletionListener(mp->{if(mp==player&&playing)complete();});
            base=s.start>=0&&!s.wav()?Library.ms(s.start):0;
            if(s.wav()){
                ParcelFileDescriptor fd=getContentResolver().openFileDescriptor(s.uri,"r");
                if(fd==null)throw new IOException();
                p.setDataSource(new Slice(fd,s.start,s.end));
            }else p.setDataSource(this,s.uri);
            p.setOnPreparedListener(mp->{
                if(mp!=player)return;
                try{
                    if(s.ms<=0)s.ms=mp.getDuration();
                    long target=base+(restore<s.ms-300?restore:0);
                    if(target>0){
                        mp.setOnSeekCompleteListener(done->{
                            if(done==player&&loading){done.setOnSeekCompleteListener(null);begin();}
                        });
                        mp.seekTo(target,MediaPlayer.SEEK_CLOSEST);
                    }else begin();
                }catch(Exception ex){fail("無法定位曲目");}
            });
            p.prepareAsync();publish();
        }catch(Exception ex){fail("無法開啟音檔，請確認 USB 仍連接並重新掃描");}
    }
    private void begin(){
        try{
            ready=true;loading=false;player.start();playing=true;
            status=queue.size()+" 首   ·   播放中";
            publish();main.removeCallbacks(tick);main.post(tick);
        }catch(Exception e){fail("車機解碼器無法播放這首音樂");}
    }
    private void complete(){
        if(!playing)return;
        if(mode==2)select(index);
        else if(index+1<queue.size()||mode==1)skip(1);
        else{releasePlayer();restore=0;save();stopPlayback();say("已播完全部曲目");}
    }
    long position(){
        if(ready&&player!=null)try{return Math.max(0,player.getCurrentPosition()-base);}catch(Exception ignored){}
        return restore;
    }
    void seek(long value){
        if(song()==null||loading)return;
        long pos=Math.min(Math.max(0,value),Math.max(0,song().ms-1));
        if(ready&&player!=null){
            try{
                player.setOnSeekCompleteListener(mp->{if(mp==player){mp.setOnSeekCompleteListener(null);save();publish();}});
                player.seekTo(base+pos,MediaPlayer.SEEK_CLOSEST);
            }
            catch(Exception e){fail("無法跳轉，請重新選曲");return;}
        }
        restore=pos;publish();
    }
    private long savedAt;
    private final Runnable tick=new Runnable(){
        public void run(){
            if(!playing||player==null)return;
            Library.Song s=song();
            if(s.end>=0&&!s.wav()&&position()>=s.ms){complete();return;}
            long now=SystemClock.elapsedRealtime();
            if(now-savedAt>5000){save();savedAt=now;}
            main.postDelayed(this,s.end>=0&&!s.wav()?35:600);
        }
    };
    void save(){
        if(song()!=null)prefs.edit().putString("last",song().key()).putLong("pos",position()).apply();
    }
    private void focusChanged(int change){
        if(change==AudioManager.AUDIOFOCUS_GAIN){
            if(player!=null&&ready)player.setVolume(1f,1f);
            if(resumeOnGain)play();
        }else if(change==AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK){
            if(player!=null&&ready)player.setVolume(.22f,.22f);
        }else if(change==AudioManager.AUDIOFOCUS_LOSS_TRANSIENT)pause(true);
        else if(change==AudioManager.AUDIOFOCUS_LOSS)pause(false);
    }
    private void abandon(){
        resumeOnGain=false;
        if(focusHeld){audio.abandonAudioFocusRequest(focus);focusHeld=false;}
    }
    void pause(boolean transientLoss){
        resumeOnGain=transientLoss&&(playing||loading||resumeOnGain);
        if(loading)releasePlayer();
        if(playing&&ready){
            try{player.pause();restore=position();player.setVolume(1f,1f);}catch(Exception ignored){}
        }
        playing=false;
        main.removeCallbacks(tick);save();
        if(!transientLoss)abandon();
        if(song()!=null){status=queue.size()+" 首   ·   已暫停";publish();}
        if(!transientLoss&&foreground){
            stopForeground(STOP_FOREGROUND_DETACH);
            foreground=false;
            stopSelf();
        }
    }
    private void releasePlayer(){
        main.removeCallbacks(tick);
        MediaPlayer p=player;player=null;ready=playing=loading=false;
        if(p!=null)p.release();
    }
    private void fail(String problem){stopPlayback();say(problem);}
    void stopPlayback(){
        if(ready){restore=position();save();}
        releasePlayer();abandon();session.setActive(false);
        if(foreground){stopForeground(STOP_FOREGROUND_REMOVE);foreground=false;stopSelf();}
        getSystemService(NotificationManager.class).cancel(41);
        changed();
    }
    private Notification notification(){
        Library.Song s=song();
        return new Notification.Builder(this,"music").setSmallIcon(R.drawable.wave)
            .setContentTitle(s.title).setContentText(s.artist+"  ·  "+s.album)
            .setContentIntent(openApp()).setOnlyAlertOnce(true).setOngoing(playing)
            .setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()))
            .addAction(new Notification.Action.Builder(android.R.drawable.ic_menu_close_clear_cancel,"停止",
            PendingIntent.getService(this,1,new Intent(this,Radio.class).setAction("stop"),PendingIntent.FLAG_IMMUTABLE)).build()).build();
    }
    private void publish(){
        Library.Song s=song();if(s==null)return;
        session.setMetadata(new MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE,s.title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST,s.artist).putString(MediaMetadata.METADATA_KEY_ALBUM,s.album)
            .putLong(MediaMetadata.METADATA_KEY_DURATION,s.ms).build());
        long actions=PlaybackState.ACTION_PLAY_PAUSE|PlaybackState.ACTION_PLAY|PlaybackState.ACTION_PAUSE|
            PlaybackState.ACTION_SEEK_TO|PlaybackState.ACTION_SKIP_TO_NEXT|PlaybackState.ACTION_SKIP_TO_PREVIOUS|PlaybackState.ACTION_STOP;
        session.setPlaybackState(new PlaybackState.Builder().setActions(actions)
            .setState(playing?PlaybackState.STATE_PLAYING:loading?PlaybackState.STATE_BUFFERING:PlaybackState.STATE_PAUSED,position(),playing?1:0).build());
        if(foreground)getSystemService(NotificationManager.class).notify(41,notification());
        changed();
    }
    @Override public void onDestroy(){
        finished=true;io.shutdownNow();listener=null;stopPlayback();
        unregisterReceiver(unplugged);session.release();super.onDestroy();
    }
}
