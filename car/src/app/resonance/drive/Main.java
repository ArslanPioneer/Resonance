package app.resonance.drive;

import android.app.*;
import android.content.*;
import android.graphics.*;
import android.graphics.drawable.*;
import android.net.Uri;
import android.os.*;
import android.os.storage.StorageManager;
import android.os.storage.StorageVolume;
import android.text.TextUtils;
import android.view.*;
import android.widget.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;

public final class Main extends Activity {
    static final int BG=0xff141615, PANEL=0xff1e211f,ORANGE=0xffffae74, INK=0xfff7f2e8,DIM=0xffabb3ad,LINE=0xff383a38;
    static final int FOLDER=11,FILES=12;
    Radio radio;
    boolean bound,dragging,albums,showRemoved;
    TextView bin;
    String selectedAlbum;
    LinearLayout root,body,hero,listBox;
    TextView status,now,artist,format,choose,rescan,files,tab,label,elapsed,total,loop,empty;
    SeekBar bar;
    ListView list;
    Rows rows;
    ImageView cover;
    Symbol play;
    final List<Integer> display=new ArrayList<>();
    final Map<String,Integer> counts=new HashMap<>();
    final ExecutorService images=Executors.newSingleThreadExecutor();
    private String artwork="";
    private int lastIndex=-1;

    int dp(int x){return Math.round(x*getResources().getDisplayMetrics().density);}
    LinearLayout linear(boolean vertical){
        LinearLayout l=new LinearLayout(this);
        l.setOrientation(vertical?LinearLayout.VERTICAL:LinearLayout.HORIZONTAL);
        l.setGravity(Gravity.CENTER_VERTICAL);return l;
    }
    LinearLayout.LayoutParams lp(int w,int h,float weight){
        return new LinearLayout.LayoutParams(w>0?dp(w):w,h>0?dp(h):h,weight);
    }
    TextView text(String s,int size,int color,boolean bold){
        TextView v=new TextView(this);v.setText(s);v.setTextSize(size);v.setTextColor(color);
        v.setGravity(Gravity.CENTER_VERTICAL);v.setSingleLine();v.setIncludeFontPadding(false);
        v.setEllipsize(TextUtils.TruncateAt.END);if(bold)v.setTypeface(Typeface.DEFAULT_BOLD);return v;
    }
    GradientDrawable shape(int color,int radius){
        GradientDrawable d=new GradientDrawable();d.setCornerRadius(dp(radius));d.setColor(color);return d;
    }
    void press(View v,int color,int radius){
        v.setBackground(new RippleDrawable(android.content.res.ColorStateList.valueOf(0x40ffad75),shape(color,radius),shape(Color.WHITE,radius)));
        v.setFocusable(true);
    }
    TextView action(String title,boolean primary,Runnable click){
        TextView t=text(title,15,primary?BG:INK,true);
        t.setGravity(Gravity.CENTER);t.setPadding(dp(15),0,dp(15),0);
        press(t,primary?ORANGE:0xff2d302e,26);t.setOnClickListener(v->click.run());return t;
    }
    void space(LinearLayout box,int n){box.addView(new View(this),lp(n,n,0));}
    void divider(){View line=new View(this);line.setBackgroundColor(LINE);root.addView(line,lp(-1,1,0));}
    final class Symbol extends View{
        int which;
        Symbol(int which,String label,Runnable click){
            super(Main.this);this.which=which;setContentDescription(label);
            press(this,which==0?ORANGE:0x00ffffff,40);setOnClickListener(v->click.run());
        }
        protected void onDraw(Canvas c){
            super.onDraw(c);
            Paint p=new Paint(Paint.ANTI_ALIAS_FLAG);p.setColor(which==0?BG:INK);
            float x=getWidth()/2f,y=getHeight()/2f;
            c.translate(x,y);float u=dp(1);
            if(which==0&&radio!=null&&(radio.playing||radio.loading)){
                c.drawRect(-9*u,-11*u,-3*u,11*u,p);c.drawRect(3*u,-11*u,9*u,11*u,p);
            }else{
                if(which<0)c.scale(-1,1);
                Path path=new Path();path.moveTo(-8*u,-11*u);path.lineTo(10*u,0);path.lineTo(-8*u,11*u);path.close();c.drawPath(path,p);
                if(which!=0)c.drawRect(9*u,-11*u,13*u,11*u,p);
            }
        }
    }
    @Override public void onCreate(Bundle saved){
        super.onCreate(saved);
        getWindow().setStatusBarColor(BG);getWindow().setNavigationBarColor(PANEL);
        root=linear(true);root.setBackgroundColor(BG);
        if(Build.VERSION.SDK_INT>=35)root.setOnApplyWindowInsetsListener((v,i)->{
            android.graphics.Insets in=i.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
            v.setPadding(in.left,in.top,in.right,in.bottom);return i;
        });
        boolean compact=getResources().getConfiguration().screenWidthDp<750;
        int pad=compact?12:26;
        LinearLayout head=linear(false);head.setPadding(dp(pad),0,dp(pad),0);
        ImageView logo=new ImageView(this);logo.setImageResource(R.drawable.logo);
        head.addView(logo,lp(40,40,0));space(head,10);
        TextView brand=text(compact?"Drive":"Resonance",compact?17:23,INK,true);
        brand.setTypeface(Typeface.SERIF,Typeface.BOLD);head.addView(brand);
        if(!compact){space(head,10);TextView drive=text("DRIVE",11,ORANGE,true);drive.setLetterSpacing(.15f);head.addView(drive);}
        status=text("讀取中…",13,DIM,false);status.setGravity(Gravity.CENTER);
        head.addView(status,lp(0,-1,1));
        files=action("選檔",false,()->pick(false));head.addView(files,lp(-2,46,0));space(head,10);
        rescan=action("重掃",false,()->{if(radio!=null)radio.rescan();});head.addView(rescan,lp(-2,46,0));space(head,10);
        choose=action(compact?"USB 資料夾":"選擇 USB 資料夾",true,()->pick(true));head.addView(choose,lp(-2,46,0));
        root.addView(head,lp(-1,compact?62:74,0));divider();
        body=linear(compact);root.addView(body,lp(-1,0,1));
        hero=linear(true);hero.setGravity(Gravity.CENTER_HORIZONTAL);hero.setPadding(dp(pad),dp(16),dp(pad),dp(12));
        hero.setBackground(new GradientDrawable(GradientDrawable.Orientation.TL_BR,new int[]{0xff3a2d26,0xff1e201e,BG}));
        cover=new ImageView(this);cover.setScaleType(ImageView.ScaleType.FIT_CENTER);cover.setImageResource(R.drawable.logo);
        hero.addView(cover,lp(-1,0,1));space(hero,12);
        now=text("插入 USB 隨身碟",compact?19:23,INK,true);
        artist=text("在上方選擇音樂資料夾",15,DIM,false);
        format=text("FLAC   /   WAV + CUE",13,ORANGE,false);
        for(TextView t:new TextView[]{now,artist,format}){
            t.setGravity(Gravity.CENTER);hero.addView(t,lp(-1,-2,0));space(hero,6);
        }
        listBox=linear(true);listBox.setPadding(dp(pad),0,dp(pad),0);
        if(compact){body.addView(hero,lp(-1,0,.38f));body.addView(listBox,lp(-1,0,.62f));}
        else{body.addView(hero,lp(0,-1,.39f));body.addView(listBox,lp(0,-1,.61f));}
        refreshListHead();
        list=new ListView(this);list.setDivider(new ColorDrawable(0xff303330));list.setDividerHeight(1);
        rows=new Rows();list.setAdapter(rows);
        list.setOnItemClickListener((parent,v,pos,id)->{
            if(radio==null||pos>=display.size())return;
            int idx=display.get(pos);
            if(showRemoved){confirmChange(radio.removed.get(idx),false);return;}
            if(albums){selectedAlbum=radio.queue.get(idx).album;albums=false;rebuild();list.setSelection(0);}
            else if(idx==radio.index)radio.toggle();else radio.select(idx);
        });
        listBox.addView(list,lp(-1,0,1));
        empty=text("",16,DIM,false);empty.setSingleLine(false);empty.setGravity(Gravity.CENTER);
        empty.setLineSpacing(dp(6),1);listBox.addView(empty,lp(-1,0,1));list.setEmptyView(empty);
        divider();
        LinearLayout deck=linear(false);deck.setBackgroundColor(PANEL);deck.setPadding(dp(pad),0,dp(pad),0);
        deck.addView(new Symbol(-1,"上一首",()->{if(radio!=null)radio.skip(-1);}),lp(54,56,0));
        play=new Symbol(0,"播放",()->{if(radio!=null)radio.toggle();});deck.addView(play,lp(60,60,0));
        deck.addView(new Symbol(1,"下一首",()->{if(radio!=null)radio.skip(1);}),lp(54,56,0));
        elapsed=text("0:00",14,DIM,false);elapsed.setGravity(Gravity.CENTER);total=text("0:00",14,DIM,false);
        deck.addView(elapsed,lp(56,-1,0));
        bar=new SeekBar(this);bar.setMax(10000);bar.setContentDescription("播放進度");
        bar.setProgressTintList(android.content.res.ColorStateList.valueOf(ORANGE));
        bar.setThumbTintList(android.content.res.ColorStateList.valueOf(ORANGE));
        bar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener(){
            public void onStartTrackingTouch(SeekBar b){dragging=true;}
            public void onProgressChanged(SeekBar b,int p,boolean user){if(user&&radio!=null&&radio.song()!=null)elapsed.setText(time(radio.song().ms*p/10000));}
            public void onStopTrackingTouch(SeekBar b){dragging=false;if(radio!=null&&radio.song()!=null)radio.seek(radio.song().ms*b.getProgress()/10000);}
        });
        deck.addView(bar,lp(0,52,1));deck.addView(total,lp(56,-1,0));
        loop=action("依序播放",false,()->{if(radio!=null)radio.setMode();});deck.addView(loop,lp(-2,48,0));
        root.addView(deck,lp(-1,compact?74:86,0));
        setContentView(root);empty.setText("正在連接播放器…");
        bound=bindService(new Intent(this,Radio.class),connection,BIND_AUTO_CREATE);
    }
    private void refreshListHead(){
        LinearLayout head=linear(false);
        label=text("本機音樂",20,INK,true);head.addView(label,lp(0,-1,1));
        tab=action("專輯",false,()->{
            if(showRemoved){showRemoved=false;albums=false;}
            else if(selectedAlbum!=null){selectedAlbum=null;albums=true;}else albums=!albums;
            rebuild();list.setSelection(0);
        });
        bin=action("已移除",false,()->{
            showRemoved=true;albums=false;selectedAlbum=null;rebuild();list.setSelection(0);
        });
        head.addView(bin,lp(-2,46,0));space(head,8);
        head.addView(tab,lp(-2,46,0));space(head,8);
        TextView locate=action("當前",false,()->{
            selectedAlbum=null;albums=false;showRemoved=false;rebuild();if(radio!=null)list.setSelection(Math.max(0,radio.index-1));
        });
        head.addView(locate,lp(-2,46,0));
        listBox.addView(head,lp(-1,68,0));
    }
    final ServiceConnection connection=new ServiceConnection(){
        public void onServiceConnected(ComponentName n,IBinder binder){
            radio=((Radio.Link)binder).player();radio.listener=Main.this::update;update();
        }
        public void onServiceDisconnected(ComponentName n){radio=null;status.setText("播放器已斷線，請重新開啟");}
    };
    private void pick(boolean folder){
        Intent i=new Intent(folder?Intent.ACTION_OPEN_DOCUMENT_TREE:Intent.ACTION_OPEN_DOCUMENT);
        if(folder&&Build.VERSION.SDK_INT>=29){
            // Start at the removable volume, while keeping the standard permission dialog.
            try{
                for(StorageVolume volume:getSystemService(StorageManager.class).getStorageVolumes()){
                    String state=volume.getState();
                    if(volume.isRemovable()&&(Environment.MEDIA_MOUNTED.equals(state)||Environment.MEDIA_MOUNTED_READ_ONLY.equals(state))){
                        i=volume.createOpenDocumentTreeIntent();break;
                    }
                }
            }catch(RuntimeException ignored){}
        }
        i.removeFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        if(!folder)i.setType("*/*").addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_ALLOW_MULTIPLE,true);
        try{startActivityForResult(i,folder?FOLDER:FILES);}
        catch(ActivityNotFoundException|SecurityException e){
            if(folder)try{
                startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION),FOLDER);
                return;
            }catch(ActivityNotFoundException|SecurityException ignored){}
            problem("車機未提供此系統檔案選擇器，請嘗試另一個入口。");
        }
    }
    void problem(String message){Toast.makeText(this,message,Toast.LENGTH_LONG).show();status.setText(message);}
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(result!=RESULT_OK||data==null||radio==null)return;
        if(request==FOLDER&&data.getData()!=null){
            Uri u=data.getData();
            try{getContentResolver().takePersistableUriPermission(u,Intent.FLAG_GRANT_READ_URI_PERMISSION);}
            catch(SecurityException e){Toast.makeText(this,"車機只授權此次讀取，下次可能需重選",Toast.LENGTH_LONG).show();}
            selectedAlbum=null;albums=false;showRemoved=false;radio.scan(u,Collections.emptyList());
        }else if(request==FILES){
            ArrayList<Uri> uris=new ArrayList<>();ClipData clip=data.getClipData();
            if(clip!=null){for(int i=0;i<clip.getItemCount();i++)uris.add(clip.getItemAt(i).getUri());}
            else if(data.getData()!=null)uris.add(data.getData());
            selectedAlbum=null;albums=false;showRemoved=false;radio.scan(null,uris);
        }
    }
    private void confirmChange(Library.Song target,boolean remove){
        if(radio==null||radio.scanning)return;
        if(!remove){
            radio.setRemoved(target,false);
            return;
        }
        String info=target.start>=0?"只移除此 CUE 分軌，整軌音檔和其他歌曲都會保留。":"原始音檔會保留。";
        new AlertDialog.Builder(this).setTitle("從曲庫移除歌曲？")
            .setMessage("「"+target.title+"」\n"+target.artist+" · "+target.album+"\n\n"+info+"重掃時會略過這首歌，可在「已移除」復原。")
            .setNegativeButton("取消",null)
            .setPositiveButton("移除",(d,which)->{
                if(radio!=null)radio.setRemoved(target,true);
            }).show();
    }
    void rebuild(){
        if(radio==null)return;
        display.clear();counts.clear();
        if(radio.removed.isEmpty())showRemoved=false;
        bin.setVisibility(!showRemoved&&!radio.removed.isEmpty()?View.VISIBLE:View.GONE);
        bin.setText("已移除 "+radio.removed.size());
        if(showRemoved){
            for(int i=0;i<radio.removed.size();i++)display.add(i);
            label.setText("已移除  ·  "+display.size());tab.setText("返回單曲");
            rows.notifyDataSetChanged();return;
        }
        for(int i=0;i<radio.queue.size();i++){
            Library.Song s=radio.queue.get(i);
            int count=counts.getOrDefault(s.album,0);counts.put(s.album,count+1);
            if(albums?count==0:selectedAlbum==null||selectedAlbum.equals(s.album))display.add(i);
        }
        if(selectedAlbum!=null&&display.isEmpty()){selectedAlbum=null;rebuild();return;}
        label.setText(albums?"專輯  ·  "+display.size():selectedAlbum!=null?selectedAlbum:"全部歌曲");
        tab.setText(albums?"單曲":selectedAlbum==null?"專輯":"返回專輯");
        rows.notifyDataSetChanged();
    }
    void update(){
        if(radio==null)return;
        boolean busy=radio.scanning;
        for(View v:new View[]{choose,files,rescan}){v.setEnabled(!busy);v.setAlpha(busy?.5f:1f);}
        rescan.setVisibility(radio.hasTree()?View.VISIBLE:View.GONE);
        status.setText(radio.status);status.setTextColor(radio.status.contains("首")?DIM:ORANGE);
        empty.setText(busy?"正在讀取音樂與 CUE…":!radio.removed.isEmpty()?"已移除全部歌曲\n點「已移除」即可復原":radio.status+"\n\n選擇隨身碟內的 Music 子資料夾\n支援 FLAC、PCM WAV 及同資料夾的 CUE\n\n使用「選檔」時，請同時選取 CUE 和音檔");
        loop.setText(new String[]{"依序播放","全部循環","單曲循環"}[radio.mode]);
        play.setContentDescription(radio.playing||radio.loading?"暫停":"播放");play.invalidate();
        Library.Song s=radio.song();bar.setEnabled(s!=null&&!radio.loading);
        rebuild();
        if(s!=null){
            now.setText(s.title);artist.setText((s.artist.isEmpty()?"":s.artist+"   ·   ")+s.album);
            format.setText(s.format);total.setText(time(s.ms));showCover(s);
            if(lastIndex!=radio.index){
                lastIndex=radio.index;
                int pos=display.indexOf(lastIndex);
                if(!albums&&!showRemoved&&pos>=0)list.setSelection(Math.max(0,pos-1));
            }
        }else{
            lastIndex=-1;artwork="";cover.setImageResource(R.drawable.logo);
            now.setText(radio.removed.isEmpty()?"插入 USB 隨身碟":"尚未選曲");
            artist.setText(radio.removed.isEmpty()?"在上方選擇音樂資料夾":"原始音檔已保留");
            format.setText("FLAC   /   WAV + CUE");
            elapsed.setText("0:00");total.setText("0:00");bar.setProgress(0);
        }
        progress();
    }
    void showCover(Library.Song s){
        String key=s.cover!=null?s.cover.toString():s.albumKey();
        if(artwork.equals(key))return;
        artwork=key;cover.setImageResource(R.drawable.logo);
        if(s.cover==null)return;
        images.execute(()->{
            try{
                BitmapFactory.Options opts=new BitmapFactory.Options();opts.inJustDecodeBounds=true;
                try(InputStream in=getContentResolver().openInputStream(s.cover)){BitmapFactory.decodeStream(in,null,opts);}
                if(opts.outWidth<=0||opts.outHeight<=0)return;
                opts.inJustDecodeBounds=false;opts.inSampleSize=1;
                while(Math.max(opts.outWidth,opts.outHeight)/opts.inSampleSize>1100)opts.inSampleSize*=2;
                try(InputStream in=getContentResolver().openInputStream(s.cover)){
                    Bitmap bm=BitmapFactory.decodeStream(in,null,opts);
                    if(bm!=null)runOnUiThread(()->{if(key.equals(artwork)&&!isDestroyed())cover.setImageBitmap(bm);});
                }
            }catch(Exception ignored){}
        });
    }
    static String time(long ms){return String.format(Locale.ROOT,"%d:%02d",ms/60000,ms/1000%60);}
    void progress(){
        if(radio==null||radio.song()==null||dragging)return;
        long p=radio.position();elapsed.setText(time(p));
        bar.setProgress((int)(p*10000/Math.max(1,radio.song().ms)));
    }
    final Runnable timer=new Runnable(){public void run(){progress();root.postDelayed(this,300);}};
    @Override protected void onResume(){super.onResume();root.post(timer);}
    @Override protected void onPause(){root.removeCallbacks(timer);if(radio!=null)radio.save();super.onPause();}
    @Override protected void onDestroy(){
        images.shutdownNow();if(radio!=null)radio.listener=null;
        if(bound)unbindService(connection);super.onDestroy();
    }
    final class Rows extends BaseAdapter{
        public int getCount(){return display.size();}
        public Object getItem(int pos){return display.get(pos);}
        public long getItemId(int pos){return display.get(pos);}
        public View getView(int pos,View reused,ViewGroup parent){
            LinearLayout row=(LinearLayout)reused;
            if(row==null){
                row=linear(false);row.setLayoutParams(new AbsListView.LayoutParams(-1,dp(68)));
                row.addView(text("",14,DIM,true),lp(46,-1,0));
                LinearLayout copy=linear(true);copy.addView(text("",18,INK,true));space(copy,3);copy.addView(text("",13,DIM,false));
                row.addView(copy,lp(0,-1,1));row.addView(text("",14,DIM,false),lp(68,-1,0));
                TextView remove=text("",15,DIM,true);
                remove.setGravity(Gravity.CENTER);press(remove,Color.TRANSPARENT,18);
                remove.setFocusable(false);row.addView(remove,lp(56,52,0));
            }
            int index=display.get(pos);
            boolean restore=showRemoved;
            Library.Song s=(restore?radio.removed:radio.queue).get(index);
            TextView remove=(TextView)row.getChildAt(3);
            remove.setVisibility(albums?View.GONE:View.VISIBLE);
            remove.setText(restore?"復原":"移除");
            remove.setTextColor(restore?ORANGE:DIM);
            remove.setContentDescription((restore?"復原":"從曲庫移除")+s.title);
            remove.setOnClickListener(v->confirmChange(s,!restore));
            remove.setFocusable(false);
            remove.setEnabled(!radio.scanning);
            boolean active=!restore&&!albums&&index==radio.index;
            row.setBackgroundColor(active?0xff342920:Color.TRANSPARENT);
            TextView num=(TextView)row.getChildAt(0);num.setGravity(Gravity.CENTER);
            num.setText(active&&radio.playing?"▶":String.format(Locale.ROOT,"%02d",pos+1));num.setTextColor(active?ORANGE:DIM);
            LinearLayout copy=(LinearLayout)row.getChildAt(1);
            TextView title=(TextView)copy.getChildAt(0);title.setText(albums?s.album:s.title);title.setTextColor(active?ORANGE:INK);
            ((TextView)copy.getChildAt(2)).setText((s.artist.isEmpty()?"":s.artist+"   ·   ")+(albums?s.format:s.album));
            TextView duration=(TextView)row.getChildAt(2);duration.setGravity(Gravity.CENTER);
            duration.setText(albums?counts.get(s.album)+" 首":time(s.ms));return row;
        }
    }
}
